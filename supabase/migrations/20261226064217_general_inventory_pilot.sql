-- General: inventario opcional y aislado. Cero comercios habilitados por defecto.
-- No cambios en productos, ventas existentes ni otros rubros.
SET LOCAL lock_timeout='4s';
CREATE TABLE maxinego_internal.general_inventory_controls (
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 changed_by uuid NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE maxinego_internal.general_inventory_stock (
 tenant_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
 product_id uuid NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE RESTRICT,
 tracked boolean NOT NULL DEFAULT true,
 sku text CHECK(sku IS NULL OR length(sku) BETWEEN 1 AND 100),
 available integer NOT NULL CHECK(available BETWEEN 0 AND 1000000000),
 low_threshold integer NOT NULL CHECK(low_threshold BETWEEN 0 AND 1000000000),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,product_id)
);
CREATE UNIQUE INDEX general_inventory_sku_unique ON maxinego_internal.general_inventory_stock(tenant_id,lower(sku)) WHERE tracked AND sku IS NOT NULL;
CREATE TABLE maxinego_internal.general_inventory_holds (
 tenant_id uuid NOT NULL,
 product_id uuid NOT NULL,
 order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
 order_item_id uuid PRIMARY KEY REFERENCES public.order_items(id) ON DELETE RESTRICT,
 quantity integer NOT NULL CHECK(quantity>0),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN('reserved','consumed','released')),
 created_at timestamptz NOT NULL DEFAULT now(),
 closed_at timestamptz,
 FOREIGN KEY(tenant_id,product_id) REFERENCES maxinego_internal.general_inventory_stock(tenant_id,product_id) ON DELETE RESTRICT,
 CHECK((state='reserved')=(closed_at IS NULL))
);
CREATE INDEX general_inventory_order_holds ON maxinego_internal.general_inventory_holds(tenant_id,order_id,state);
CREATE INDEX general_inventory_product_holds ON maxinego_internal.general_inventory_holds(tenant_id,product_id,state);
CREATE TABLE maxinego_internal.general_inventory_events (
 tenant_id uuid NOT NULL,
 product_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('init','adjust','disable','reserve','release','consume')),
 delta integer NOT NULL,
 available_after integer NOT NULL CHECK(available_after>=0),
 actor uuid,
 reason text NOT NULL CHECK(length(reason)<=120),
 request jsonb,
 order_item_id uuid REFERENCES maxinego_internal.general_inventory_holds(order_item_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,operation_id),
 FOREIGN KEY(tenant_id,product_id) REFERENCES maxinego_internal.general_inventory_stock(tenant_id,product_id) ON DELETE RESTRICT
);
CREATE INDEX general_inventory_event_history ON maxinego_internal.general_inventory_events(tenant_id,product_id,created_at DESC,operation_id);
ALTER TABLE maxinego_internal.general_inventory_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.general_inventory_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.general_inventory_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.general_inventory_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE maxinego_internal.general_inventory_controls,maxinego_internal.general_inventory_stock,maxinego_internal.general_inventory_holds,maxinego_internal.general_inventory_events FROM PUBLIC,anon,authenticated,service_role;

-- Serializa compras y movimientos manuales por comercio; otros rubros siguen su flujo.
CREATE FUNCTION maxinego_internal.general_inventory_lock(t uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT pg_advisory_xact_lock(hashtextextended(t::text,4260));
$$;
REVOKE ALL ON FUNCTION maxinego_internal.general_inventory_lock(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.general_inventory_admin(t uuid, op text, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE
 actor uuid:=auth.uid(); enabled boolean; shop public.stores%rowtype;
 p uuid; token uuid; expected uuid; row_stock maxinego_internal.general_inventory_stock%rowtype;
 old_event maxinego_internal.general_inventory_events%rowtype; delta_i integer; units integer; minimum integer; sku_i text; reason_i text;
 old_available integer; page_i integer; term text; items jsonb; total_i integer;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_tenant_admin(t) IS NOT TRUE THEN RAISE EXCEPTION 'Inventario no autorizado' USING ERRCODE='42501'; END IF;
 SELECT * INTO shop FROM public.stores WHERE id=t;
 IF NOT FOUND OR shop.store_type::text<>'general' THEN RAISE EXCEPTION 'Inventario exclusivo de Comercio General' USING ERRCODE='42501'; END IF;
 IF op IS NULL OR op NOT IN('status','control','list','history','init','adjust','disable') OR jsonb_typeof(payload) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Operación inválida' USING ERRCODE='22023'; END IF;
 SELECT coalesce((SELECT c.enabled FROM maxinego_internal.general_inventory_controls c WHERE c.tenant_id=t),false) INTO enabled;
 IF op='status' THEN RETURN jsonb_build_object('enabled',enabled); END IF;
 IF op='control' THEN
   IF maxinego_internal.is_superadmin() IS NOT TRUE OR jsonb_typeof(payload->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Solo SuperAdmin' USING ERRCODE='42501'; END IF;
   PERFORM maxinego_internal.general_inventory_lock(t);
   enabled:=(payload->>'enabled')::boolean;
   IF enabled AND (shop.plan_id NOT IN ('basic','pro') OR shop.status::text NOT IN ('activo','prueba','inactivo')) THEN RAISE EXCEPTION 'Comercio no elegible' USING ERRCODE='22023'; END IF;
   IF NOT enabled AND (EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_stock s WHERE s.tenant_id=t AND s.tracked) OR EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_holds h WHERE h.tenant_id=t AND h.state='reserved')) THEN RAISE EXCEPTION 'Desactivá primero el seguimiento de los productos sin reservas pendientes' USING ERRCODE='22023'; END IF;
   INSERT INTO maxinego_internal.general_inventory_controls VALUES(t,enabled,actor,now())
    ON CONFLICT(tenant_id) DO UPDATE SET enabled=excluded.enabled,changed_by=actor,changed_at=now();
   RETURN jsonb_build_object('enabled',enabled);
 END IF;
 IF NOT enabled THEN RAISE EXCEPTION 'Inventario no habilitado' USING ERRCODE='42501'; END IF;
 IF op='list' THEN
   page_i:=coalesce((payload->>'page')::integer,0);term:=left(coalesce(payload->>'query',''),100);
   IF page_i NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'Página inválida' USING ERRCODE='22023'; END IF;
   SELECT count(*) INTO total_i FROM public.products x LEFT JOIN maxinego_internal.general_inventory_stock s ON s.tenant_id=t AND s.product_id=x.id
     WHERE x.tenant_id=t AND (strpos(lower(x.name),lower(term))>0 OR term='' OR strpos(lower(coalesce(s.sku,'')),lower(term))>0);
   SELECT coalesce(jsonb_agg(q ORDER BY q->>'name',q->>'id'),'[]'::jsonb) INTO items FROM (
    SELECT jsonb_build_object('id',x.id,'name',x.name,'status',x.status,'manual_available',x.is_available,'tracked',coalesce(s.tracked,false),'sku',s.sku,'available',s.available,'low_threshold',s.low_threshold,'revision',s.revision) q
     FROM public.products x LEFT JOIN maxinego_internal.general_inventory_stock s ON s.tenant_id=t AND s.product_id=x.id
     WHERE x.tenant_id=t AND (strpos(lower(x.name),lower(term))>0 OR term='' OR strpos(lower(coalesce(s.sku,'')),lower(term))>0)
     ORDER BY lower(x.name),x.id LIMIT 20 OFFSET page_i*20
   ) a;
   RETURN jsonb_build_object('enabled',true,'total',total_i,'items',items);
 END IF;
 p:=(payload->>'product_id')::uuid;
 IF p IS NULL OR NOT EXISTS(SELECT 1 FROM public.products x WHERE x.id=p AND x.tenant_id=t) THEN RAISE EXCEPTION 'Producto no encontrado' USING ERRCODE='42501'; END IF;
 IF op='history' THEN
   SELECT coalesce(jsonb_agg(q ORDER BY q->>'created_at' DESC),'[]'::jsonb) INTO items FROM (
    SELECT jsonb_build_object('kind',e.kind,'delta',e.delta,'available_after',e.available_after,'reason',e.reason,'created_at',e.created_at) q
    FROM maxinego_internal.general_inventory_events e WHERE e.tenant_id=t AND e.product_id=p ORDER BY e.created_at DESC,e.operation_id LIMIT 30
   ) a;
   RETURN jsonb_build_object('events',items);
 END IF;
 PERFORM maxinego_internal.general_inventory_lock(t);
 IF NOT EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_controls c WHERE c.tenant_id=t AND c.enabled) OR NOT EXISTS(SELECT 1 FROM public.stores x WHERE x.id=t AND x.store_type::text='general' AND x.plan_id IN('basic','pro') AND x.status::text IN('activo','prueba','inactivo')) THEN RAISE EXCEPTION 'Inventario no disponible' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.products x WHERE x.id=p AND x.tenant_id=t FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Producto no encontrado' USING ERRCODE='42501'; END IF;
 token:=(payload->>'operation_id')::uuid; expected:=(payload->>'revision')::uuid;
 IF token IS NULL THEN RAISE EXCEPTION 'Identificador requerido' USING ERRCODE='22023'; END IF;
 SELECT * INTO old_event FROM maxinego_internal.general_inventory_events e WHERE e.tenant_id=t AND e.operation_id=token;
 IF FOUND THEN
   IF old_event.product_id<>p OR old_event.kind<>op OR old_event.request IS DISTINCT FROM payload OR old_event.actor IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Identificador de movimiento ocupado' USING ERRCODE='23505'; END IF;
   RETURN jsonb_build_object('ok',true,'duplicate',true);
 END IF;
 SELECT * INTO row_stock FROM maxinego_internal.general_inventory_stock s WHERE s.tenant_id=t AND s.product_id=p FOR UPDATE;
 IF row_stock.revision IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Stock cambió; recargá antes de continuar' USING ERRCODE='40001'; END IF;
 old_available:=coalesce(row_stock.available,0);
 reason_i:=btrim(coalesce(payload->>'reason',''));
 IF reason_i='' OR length(reason_i)>120 THEN RAISE EXCEPTION 'Motivo requerido (máximo 120 caracteres)' USING ERRCODE='22023'; END IF;
 IF op='disable' THEN
   IF row_stock.tracked IS NOT TRUE OR EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_holds h WHERE h.tenant_id=t AND h.product_id=p AND h.state='reserved') THEN RAISE EXCEPTION 'Hay reservas pendientes o no está en seguimiento' USING ERRCODE='22023'; END IF;
   UPDATE maxinego_internal.general_inventory_stock SET tracked=false,revision=gen_random_uuid(),updated_at=now() WHERE tenant_id=t AND product_id=p;
   units:=old_available;
 ELSE
   sku_i:=nullif(btrim(coalesce(payload->>'sku','')),'');minimum:=(payload->>'low_threshold')::integer;
   IF length(sku_i)>100 OR minimum IS NULL OR minimum NOT BETWEEN 0 AND 1000000000 THEN RAISE EXCEPTION 'SKU o umbral inválido' USING ERRCODE='22023'; END IF;
   IF op='init' THEN
      IF row_stock.tracked IS TRUE OR EXISTS(SELECT 1 FROM public.order_items i JOIN public.orders o ON o.id=i.order_id AND o.tenant_id=i.tenant_id WHERE i.tenant_id=t AND i.product_id=p AND o.status::text NOT IN ('completado','cancelado')) THEN RAISE EXCEPTION 'Resolver pedidos pendientes antes de habilitar stock' USING ERRCODE='22023'; END IF;
      units:=(payload->>'units')::integer;
   ELSE
      IF row_stock.tracked IS NOT TRUE THEN RAISE EXCEPTION 'Activá seguimiento primero' USING ERRCODE='22023'; END IF;
      delta_i:=(payload->>'delta')::integer;IF delta_i IS NULL OR delta_i NOT BETWEEN -1000000000 AND 1000000000 THEN RAISE EXCEPTION 'Cantidad inválida' USING ERRCODE='22023'; END IF;
      units:=old_available+delta_i;
   END IF;
   IF units IS NULL OR units NOT BETWEEN 0 AND 1000000000 OR units::bigint + coalesce((SELECT sum(h.quantity) FROM maxinego_internal.general_inventory_holds h WHERE h.tenant_id=t AND h.product_id=p AND h.state='reserved'),0)>1000000000 THEN RAISE EXCEPTION 'Existencias insuficientes o cantidad inválida' USING ERRCODE='22023'; END IF;
   INSERT INTO maxinego_internal.general_inventory_stock(tenant_id,product_id,tracked,sku,available,low_threshold)
     VALUES(t,p,true,sku_i,units,minimum) ON CONFLICT(tenant_id,product_id) DO UPDATE SET tracked=true,sku=excluded.sku,available=excluded.available,low_threshold=excluded.low_threshold,revision=gen_random_uuid(),updated_at=now();
 END IF;
 INSERT INTO maxinego_internal.general_inventory_events(tenant_id,product_id,operation_id,kind,delta,available_after,actor,reason,request)
  VALUES(t,p,token,op,units-old_available,units,actor,reason_i,payload);
 RETURN jsonb_build_object('ok',true,'duplicate',false);
END;
$f$;
REVOKE ALL ON FUNCTION maxinego_internal.general_inventory_admin(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.general_inventory_admin(uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.general_inventory(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.general_inventory_admin(p_tenant,p_action,p_payload) $$;
REVOKE ALL ON FUNCTION public.general_inventory(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.general_inventory(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION maxinego_internal.general_inventory_reserve()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE s maxinego_internal.general_inventory_stock%rowtype; order_state text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.stores x WHERE x.id=NEW.tenant_id AND x.store_type::text='general') THEN
   IF EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_stock x WHERE x.product_id=NEW.product_id AND x.tracked) THEN RAISE EXCEPTION 'Producto de otro comercio' USING ERRCODE='42501'; END IF; RETURN NEW;
 END IF;
 PERFORM maxinego_internal.general_inventory_lock(NEW.tenant_id);
 SELECT * INTO s FROM maxinego_internal.general_inventory_stock x WHERE x.product_id=NEW.product_id AND x.tracked FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF s.tenant_id IS DISTINCT FROM NEW.tenant_id THEN RAISE EXCEPTION 'Producto de otro comercio' USING ERRCODE='42501'; END IF;
 SELECT o.status::text INTO order_state FROM public.orders o WHERE o.id=NEW.order_id AND o.tenant_id=NEW.tenant_id FOR SHARE;
 IF NOT FOUND OR order_state IN ('completado','cancelado') OR NEW.quantity IS NULL OR NEW.quantity<=0 THEN RAISE EXCEPTION 'Pedido inválido o finalizado' USING ERRCODE='22023'; END IF;
 IF s.available<NEW.quantity THEN RAISE EXCEPTION 'STOCK_INSUFFICIENT' USING ERRCODE='22023'; END IF;
 UPDATE maxinego_internal.general_inventory_stock SET available=available-NEW.quantity,revision=gen_random_uuid(),updated_at=now() WHERE tenant_id=s.tenant_id AND product_id=s.product_id RETURNING * INTO s;
 INSERT INTO maxinego_internal.general_inventory_holds(tenant_id,product_id,order_id,order_item_id,quantity) VALUES(s.tenant_id,s.product_id,NEW.order_id,NEW.id,NEW.quantity);
 INSERT INTO maxinego_internal.general_inventory_events(tenant_id,product_id,operation_id,kind,delta,available_after,actor,reason,order_item_id) VALUES(s.tenant_id,s.product_id,gen_random_uuid(),'reserve',-NEW.quantity,s.available,auth.uid(),'Reserva de pedido',NEW.id);
 RETURN NEW;
END;
$f$;
-- AFTER INSERT: the order_item FK must already exist; any error rolls back checkout completely.
CREATE TRIGGER general_inventory_reserve AFTER INSERT ON public.order_items FOR EACH ROW EXECUTE FUNCTION maxinego_internal.general_inventory_reserve();

CREATE FUNCTION maxinego_internal.general_inventory_close()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE h maxinego_internal.general_inventory_holds%rowtype; units integer; kind_i text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_holds x WHERE x.order_id=OLD.id) THEN RETURN NEW; END IF;
 IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR (OLD.status::text IN('completado','cancelado') AND OLD.status IS DISTINCT FROM NEW.status) THEN RAISE EXCEPTION 'Pedido con inventario finalizado o intransferible' USING ERRCODE='22023'; END IF;
 IF NEW.status::text NOT IN ('completado','cancelado') OR OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
 PERFORM maxinego_internal.general_inventory_lock(OLD.tenant_id);
 FOR h IN SELECT * FROM maxinego_internal.general_inventory_holds x WHERE x.tenant_id=OLD.tenant_id AND x.order_id=OLD.id AND x.state='reserved' ORDER BY x.product_id,x.order_item_id FOR UPDATE LOOP
   IF NEW.status::text='cancelado' THEN
     UPDATE maxinego_internal.general_inventory_stock SET available=available+h.quantity,revision=gen_random_uuid(),updated_at=now() WHERE tenant_id=h.tenant_id AND product_id=h.product_id RETURNING available INTO units;kind_i:='release';
   ELSE SELECT available INTO units FROM maxinego_internal.general_inventory_stock WHERE tenant_id=h.tenant_id AND product_id=h.product_id;kind_i:='consume'; END IF;
   UPDATE maxinego_internal.general_inventory_holds SET state=CASE WHEN kind_i='release' THEN 'released' ELSE 'consumed' END,closed_at=now() WHERE order_item_id=h.order_item_id;
   INSERT INTO maxinego_internal.general_inventory_events(tenant_id,product_id,operation_id,kind,delta,available_after,actor,reason,order_item_id)
    VALUES(h.tenant_id,h.product_id,gen_random_uuid(),kind_i,CASE WHEN kind_i='release' THEN h.quantity ELSE 0 END,units,auth.uid(),CASE WHEN kind_i='release' THEN 'Cancelación de pedido' ELSE 'Pedido completado' END,h.order_item_id);
 END LOOP;
 RETURN NEW;
END;
$f$;
CREATE TRIGGER general_inventory_close AFTER UPDATE OF status,tenant_id ON public.orders FOR EACH ROW EXECUTE FUNCTION maxinego_internal.general_inventory_close();

CREATE FUNCTION maxinego_internal.general_inventory_line_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_holds h WHERE h.order_item_id=OLD.id) THEN
   RAISE EXCEPTION 'Línea con inventario inmutable' USING ERRCODE='42501';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;
 IF EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_stock s WHERE s.product_id=NEW.product_id AND s.tracked) THEN RAISE EXCEPTION 'No se permite reasignar una línea a inventario' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END;
$f$;
CREATE TRIGGER general_inventory_line_guard BEFORE UPDATE OR DELETE ON public.order_items FOR EACH ROW EXECUTE FUNCTION maxinego_internal.general_inventory_line_guard();
CREATE FUNCTION maxinego_internal.general_inventory_product_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF OLD.tenant_id IS DISTINCT FROM NEW.tenant_id AND EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_stock s WHERE s.product_id=OLD.id) THEN RAISE EXCEPTION 'Producto con historial de inventario intransferible' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END;
$f$;
CREATE TRIGGER general_inventory_product_guard BEFORE UPDATE OF tenant_id ON public.products FOR EACH ROW EXECUTE FUNCTION maxinego_internal.general_inventory_product_guard();
CREATE FUNCTION maxinego_internal.general_inventory_store_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF OLD.store_type IS DISTINCT FROM NEW.store_type AND OLD.store_type::text='general' THEN
   PERFORM maxinego_internal.general_inventory_lock(OLD.id);
   IF EXISTS(SELECT 1 FROM maxinego_internal.general_inventory_stock s WHERE s.tenant_id=OLD.id AND s.tracked) THEN RAISE EXCEPTION 'Desactivá el inventario antes de cambiar de rubro' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END;
$f$;
CREATE TRIGGER general_inventory_store_guard BEFORE UPDATE OF store_type ON public.stores FOR EACH ROW EXECUTE FUNCTION maxinego_internal.general_inventory_store_guard();
REVOKE ALL ON FUNCTION maxinego_internal.general_inventory_reserve(),maxinego_internal.general_inventory_close(),maxinego_internal.general_inventory_line_guard(),maxinego_internal.general_inventory_product_guard(),maxinego_internal.general_inventory_store_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Público: únicamente IDs de artículos publicados agotados, sin unidades, SKU ni historial.
CREATE FUNCTION maxinego_internal.general_inventory_sold_out(t uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce(jsonb_agg(x.product_id ORDER BY x.product_id),'[]'::jsonb)
 FROM maxinego_internal.general_inventory_stock x
 JOIN public.stores s ON s.id=x.tenant_id
 JOIN public.products p ON p.id=x.product_id AND p.tenant_id=x.tenant_id
 WHERE x.tenant_id=t AND x.tracked AND x.available=0 AND s.store_type::text='general'
 AND s.status::text IN('activo','prueba') AND p.status::text='activo' AND p.is_available
$f$;
REVOKE ALL ON FUNCTION maxinego_internal.general_inventory_sold_out(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.general_inventory_sold_out(uuid) TO anon,authenticated,service_role;
CREATE FUNCTION public.general_inventory_sold_out(p_tenant uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.general_inventory_sold_out(p_tenant) $$;
REVOKE ALL ON FUNCTION public.general_inventory_sold_out(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.general_inventory_sold_out(uuid) TO anon,authenticated,service_role;
