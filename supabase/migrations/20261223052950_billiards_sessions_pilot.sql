-- Billar 4C: sala, partidas y consumos ficticios. Sin pedidos ni pagos reales.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.billiards_sessions_pilot (
 tenant_id uuid NOT NULL CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 id uuid NOT NULL, table_id uuid NOT NULL, table_name text NOT NULL CHECK(char_length(table_name) BETWEEN 2 AND 40),
 reservation_id uuid, mode text NOT NULL CHECK(mode IN ('free','reserved')),
 rate_cents int NOT NULL CHECK(rate_cents BETWEEN 100 AND 100000),
 advance_cents int NOT NULL CHECK(advance_cents>=0),
 started_at timestamptz NOT NULL, limit_at timestamptz NOT NULL CHECK(limit_at>started_at AND limit_at<=started_at+interval '24 hours'),
 ended_at timestamptz, closed_at timestamptz, play_cents int, items_cents int, settled_at timestamptz,
 revision uuid NOT NULL DEFAULT gen_random_uuid(), created_by uuid NOT NULL, updated_by uuid NOT NULL,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,reservation_id),
 FOREIGN KEY(tenant_id,table_id) REFERENCES maxinego_internal.billiards_tables_pilot(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,reservation_id) REFERENCES maxinego_internal.billiards_reservations_pilot(tenant_id,id) ON DELETE CASCADE,
 CHECK((mode='reserved')=(reservation_id IS NOT NULL)),
 CHECK(advance_cents=CASE WHEN mode='reserved' THEN rate_cents ELSE 0 END),
 CHECK((closed_at IS NULL AND ended_at IS NULL AND play_cents IS NULL AND items_cents IS NULL AND settled_at IS NULL)
 OR (closed_at IS NOT NULL AND ended_at IS NOT NULL AND play_cents IS NOT NULL AND items_cents IS NOT NULL AND ended_at BETWEEN started_at AND limit_at AND closed_at>=ended_at AND play_cents>=0 AND items_cents>=0)),
 CHECK(settled_at IS NULL OR settled_at>=closed_at)
);
CREATE UNIQUE INDEX billiards_one_live_game ON maxinego_internal.billiards_sessions_pilot(tenant_id,table_id) WHERE closed_at IS NULL;
CREATE TABLE maxinego_internal.billiards_consumptions_pilot (
 tenant_id uuid NOT NULL, session_id uuid NOT NULL, id uuid NOT NULL, sku text NOT NULL,
 label text NOT NULL, unit_cents int NOT NULL CHECK(unit_cents BETWEEN 100 AND 100000),
 quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 20), added_at timestamptz NOT NULL, added_by uuid NOT NULL,
 PRIMARY KEY(tenant_id,session_id,id),
 FOREIGN KEY(tenant_id,session_id) REFERENCES maxinego_internal.billiards_sessions_pilot(tenant_id,id) ON DELETE CASCADE
);
ALTER TABLE maxinego_internal.billiards_sessions_pilot ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.billiards_consumptions_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.billiards_sessions_pilot,maxinego_internal.billiards_consumptions_pilot FROM PUBLIC,anon,authenticated,service_role;

-- Catálogo de práctica fijo y explícito. No toca inventario ni ventas de ningún comercio.
CREATE FUNCTION maxinego_internal.billiards_test_items()
RETURNS TABLE(sku text,label text,unit_cents int) LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 VALUES ('water','Agua',500),('soda','Gaseosa',800),('beer','Cerveza',1500),('chalk','Tiza de billar',1000)
$$;
CREATE FUNCTION maxinego_internal.billiards_play_cents(p_rate int,p_start timestamptz,p_end timestamptz)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT round(p_rate*greatest(0,ceil(extract(epoch FROM p_end-p_start)/60))/60)::int
$$;
CREATE FUNCTION maxinego_internal.billiards_reservation_closed(p_tenant uuid,p_reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot s WHERE s.tenant_id=p_tenant AND s.reservation_id=p_reservation AND s.closed_at IS NOT NULL)
$$;
CREATE FUNCTION maxinego_internal.billiards_game_overlap(p_tenant uuid,p_table uuid,p_start timestamptz,p_end timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot s WHERE s.tenant_id=p_tenant AND s.table_id=p_table AND s.closed_at IS NULL AND s.started_at<p_end AND s.limit_at>p_start)
$$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_test_items(),maxinego_internal.billiards_play_cents(int,timestamptz,timestamptz),maxinego_internal.billiards_reservation_closed(uuid,uuid),maxinego_internal.billiards_game_overlap(uuid,uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- El reloj del servidor determina si el salón está abierto, incluso después de medianoche.
CREATE FUNCTION maxinego_internal.billiards_room_close(p_schedule jsonb,p_now timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT max((d.night+make_interval(mins=>(day_cfg->>'close')::int)) AT TIME ZONE 'America/La_Paz')
 FROM (SELECT (p_now AT TIME ZONE 'America/La_Paz')::date + x AS night FROM generate_series(-1,0) x) d
 CROSS JOIN LATERAL (SELECT p_schedule->(extract(isodow FROM d.night)::int-1) AS day_cfg) q
 WHERE (day_cfg->>'enabled')::boolean AND p_now>=((d.night+make_interval(mins=>(day_cfg->>'open')::int)) AT TIME ZONE 'America/La_Paz')
 AND p_now<((d.night+make_interval(mins=>(day_cfg->>'close')::int)) AT TIME ZONE 'America/La_Paz')
$$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_room_close(jsonb,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION maxinego_internal.billiards_next_block(p_tenant uuid,p_table uuid,p_now timestamptz,p_except uuid)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT min(greatest(r.starts_at,p_now)) FROM maxinego_internal.billiards_reservations_pilot r
 WHERE r.tenant_id=p_tenant AND r.table_id=p_table AND r.ends_at>p_now AND r.id IS DISTINCT FROM p_except
 AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,p_now) IN ('pending','confirmed','arrived')
 AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id)
$$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_next_block(uuid,uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vista de sala: datos mínimos, sin actores ni PII. El tiempo y los importes vienen del servidor.
CREATE FUNCTION maxinego_internal.billiards_session_snapshot(p_tenant uuid,p_schedule jsonb,p_revision uuid,p_now timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('now',p_now,'config_revision',p_revision,'closing',maxinego_internal.billiards_room_close(p_schedule,p_now),
 'catalog',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.sku) FROM maxinego_internal.billiards_test_items() i),'[]'::jsonb),
 'tables',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'enabled',t.enabled,'rate_cents',t.rate_cents,
 'free_until',least(maxinego_internal.billiards_room_close(p_schedule,p_now),maxinego_internal.billiards_next_block(p_tenant,t.id,p_now,NULL)),
 'arrived',(SELECT jsonb_build_object('id',r.id,'revision',r.revision,'rate_cents',r.rate_cents,'ends_at',r.ends_at) FROM maxinego_internal.billiards_reservations_pilot r WHERE r.tenant_id=p_tenant AND r.table_id=t.id AND r.status='arrived' AND r.starts_at<=p_now AND r.ends_at>p_now AND NOT EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot y WHERE y.tenant_id=p_tenant AND y.reservation_id=r.id) ORDER BY r.starts_at LIMIT 1)
 ) ORDER BY t.table_no) FROM maxinego_internal.billiards_tables_pilot t WHERE t.tenant_id=p_tenant),'[]'::jsonb),
 'sessions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'revision',s.revision,'table_id',s.table_id,'table_name',s.table_name,'mode',s.mode,'rate_cents',s.rate_cents,'advance_cents',s.advance_cents,'started_at',s.started_at,'limit_at',s.limit_at,'ended_at',s.ended_at,'closed_at',s.closed_at,'settled_at',s.settled_at,
 'play_cents',coalesce(s.play_cents,maxinego_internal.billiards_play_cents(s.rate_cents,s.started_at,least(p_now,s.limit_at))),
 'items_cents',coalesce(s.items_cents,i.total),'items',i.lines
 ) ORDER BY s.started_at DESC,s.id) FROM maxinego_internal.billiards_sessions_pilot s
 CROSS JOIN LATERAL (SELECT coalesce(sum(c.unit_cents*c.quantity),0)::int AS total,coalesce(jsonb_agg(jsonb_build_object('id',c.id,'sku',c.sku,'label',c.label,'unit_cents',c.unit_cents,'quantity',c.quantity) ORDER BY c.added_at,c.id),'[]'::jsonb) AS lines FROM maxinego_internal.billiards_consumptions_pilot c WHERE c.tenant_id=s.tenant_id AND c.session_id=s.id) i WHERE s.tenant_id=p_tenant),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_session_snapshot(uuid,jsonb,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION maxinego_internal.billiards_session_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 actor uuid:=auth.uid(); cfg maxinego_internal.billiards_config_pilot%ROWTYPE; tbl maxinego_internal.billiards_tables_pilot%ROWTYPE;
 s maxinego_internal.billiards_sessions_pilot%ROWTYPE; r maxinego_internal.billiards_reservations_pilot%ROWTYPE;
 item maxinego_internal.billiards_consumptions_pilot%ROWTYPE; product record;
 v_now timestamptz; closing timestamptz; cutoff timestamptz; finished timestamptz; next_block timestamptz;
 req uuid; ref uuid; item_id uuid; game_mode text; amount int; subtotal int; qty int;
 response jsonb;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
 OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Billar no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','start','extend','consume','close','settle') OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Operación inválida' USING ERRCODE='22023'; END IF;
 SELECT * INTO cfg FROM maxinego_internal.billiards_config_pilot WHERE tenant_id=p_tenant FOR UPDATE;
 IF cfg.tenant_id IS NULL THEN RAISE EXCEPTION 'Inicializá Billar primero' USING ERRCODE='22023'; END IF;
 v_now:=clock_timestamp(); closing:=maxinego_internal.billiards_room_close(cfg.schedule,v_now);
 IF p_action<>'read' THEN
  IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Confirmá la operación ficticia' USING ERRCODE='22023'; END IF;
  req:=(p_input->>'id')::uuid;
  SELECT * INTO s FROM maxinego_internal.billiards_sessions_pilot WHERE tenant_id=p_tenant AND id=req;
  IF p_action='start' THEN
   game_mode:=p_input->>'mode'; ref:=(p_input->>'reservation_id')::uuid;
   IF game_mode IS NULL OR game_mode NOT IN ('free','reserved') OR (game_mode='reserved') IS DISTINCT FROM (ref IS NOT NULL) THEN RAISE EXCEPTION 'Modo inválido' USING ERRCODE='22023'; END IF;
   IF s.id IS NOT NULL THEN
    IF s.table_id IS DISTINCT FROM (p_input->>'table_id')::uuid OR s.mode<>game_mode OR s.reservation_id IS DISTINCT FROM ref THEN RAISE EXCEPTION 'Referencia ya usada' USING ERRCODE='22023'; END IF;
   ELSE
    SELECT * INTO tbl FROM maxinego_internal.billiards_tables_pilot WHERE tenant_id=p_tenant AND id=(p_input->>'table_id')::uuid AND enabled;
    IF tbl.id IS NULL OR closing IS NULL OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot z WHERE z.tenant_id=p_tenant AND z.table_id=tbl.id AND z.closed_at IS NULL) THEN RAISE EXCEPTION 'Mesa no disponible' USING ERRCODE='40001'; END IF;
    IF p_input->>'config_revision' IS DISTINCT FROM cfg.revision::text THEN RAISE EXCEPTION 'Configuración cambió; actualizá' USING ERRCODE='40001'; END IF;
    next_block:=maxinego_internal.billiards_next_block(p_tenant,tbl.id,v_now,ref);
    cutoff:=least(closing,next_block); amount:=tbl.rate_cents;
    IF game_mode='reserved' THEN
     SELECT * INTO r FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant AND id=ref AND table_id=tbl.id AND status='arrived' AND ends_at>v_now AND starts_at<=v_now;
     IF r.id IS NULL OR p_input->>'reservation_revision' IS DISTINCT FROM r.revision::text OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot z WHERE z.tenant_id=p_tenant AND z.reservation_id=ref) THEN RAISE EXCEPTION 'Reserva no disponible' USING ERRCODE='40001'; END IF;
     cutoff:=least(cutoff,r.ends_at);amount:=r.rate_cents;
    END IF;
    IF cutoff<=v_now OR p_input->'rate_cents' IS DISTINCT FROM to_jsonb(amount) THEN RAISE EXCEPTION 'Disponibilidad o tarifa cambió' USING ERRCODE='40001'; END IF;
    IF (SELECT count(*) FROM maxinego_internal.billiards_sessions_pilot WHERE tenant_id=p_tenant)>=250 THEN RAISE EXCEPTION 'Límite de partidas del piloto' USING ERRCODE='22023'; END IF;
    INSERT INTO maxinego_internal.billiards_sessions_pilot(tenant_id,id,table_id,table_name,reservation_id,mode,rate_cents,advance_cents,started_at,limit_at,created_by,updated_by)
    VALUES(p_tenant,req,tbl.id,tbl.name,ref,game_mode,amount,CASE WHEN game_mode='reserved' THEN amount ELSE 0 END,v_now,cutoff,actor,actor);
   END IF;
  ELSE
   IF s.id IS NULL THEN RAISE EXCEPTION 'Partida no existe' USING ERRCODE='22023'; END IF;
   IF p_action='consume' THEN
    IF jsonb_typeof(p_input->'item_id') IS DISTINCT FROM 'string' OR jsonb_typeof(p_input->'quantity') IS DISTINCT FROM 'number' OR coalesce(p_input->>'quantity','') !~ '^([1-9]|1[0-9]|20)$' THEN RAISE EXCEPTION 'Consumo inválido' USING ERRCODE='22023'; END IF;
    item_id:=(p_input->>'item_id')::uuid; qty:=(p_input->>'quantity')::int;
    SELECT * INTO item FROM maxinego_internal.billiards_consumptions_pilot WHERE tenant_id=p_tenant AND session_id=s.id AND id=item_id;
    IF item.id IS NOT NULL THEN
     IF item.sku IS DISTINCT FROM p_input->>'sku' OR item.quantity<>qty THEN RAISE EXCEPTION 'Referencia ya usada' USING ERRCODE='22023'; END IF;
     RETURN maxinego_internal.billiards_session_snapshot(p_tenant,cfg.schedule,cfg.revision,v_now);
    END IF;
   END IF;
   IF p_input->>'revision' IS DISTINCT FROM s.revision::text THEN RAISE EXCEPTION 'Partida cambió; actualizá' USING ERRCODE='40001'; END IF;
   IF p_action='settle' AND s.closed_at IS NOT NULL AND s.settled_at IS NULL AND greatest(0,s.play_cents+s.items_cents-s.advance_cents)>0 THEN
    UPDATE maxinego_internal.billiards_sessions_pilot SET settled_at=v_now,revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSIF s.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Partida cerrada' USING ERRCODE='22023';
   ELSIF p_action='extend' AND s.mode='reserved' AND v_now<s.limit_at THEN
    cutoff:=s.limit_at+interval '15 minutes';
    next_block:=maxinego_internal.billiards_next_block(p_tenant,s.table_id,v_now,s.reservation_id);
    IF closing IS NULL OR cutoff>closing OR (next_block IS NOT NULL AND cutoff>next_block) OR cutoff>s.started_at+interval '24 hours' THEN RAISE EXCEPTION 'La extension invade otro turno o cierre' USING ERRCODE='40001'; END IF;
    UPDATE maxinego_internal.billiards_sessions_pilot SET limit_at=cutoff,revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSIF p_action='consume' AND v_now<s.limit_at THEN
    SELECT * INTO product FROM maxinego_internal.billiards_test_items() WHERE sku=p_input->>'sku';
    IF product.sku IS NULL OR (SELECT count(*) FROM maxinego_internal.billiards_consumptions_pilot WHERE tenant_id=p_tenant AND session_id=s.id)>=100 THEN RAISE EXCEPTION 'Consumo no válido o límite alcanzado' USING ERRCODE='22023'; END IF;
    INSERT INTO maxinego_internal.billiards_consumptions_pilot VALUES(p_tenant,s.id,item_id,product.sku,product.label,product.unit_cents,qty,v_now,actor);
    UPDATE maxinego_internal.billiards_sessions_pilot SET revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSIF p_action='close' THEN
    finished:=least(v_now,s.limit_at);
    SELECT coalesce(sum(unit_cents*quantity),0)::int INTO subtotal FROM maxinego_internal.billiards_consumptions_pilot WHERE tenant_id=p_tenant AND session_id=s.id;
    amount:=maxinego_internal.billiards_play_cents(s.rate_cents,s.started_at,finished);
    UPDATE maxinego_internal.billiards_sessions_pilot SET ended_at=finished,closed_at=v_now,play_cents=amount,items_cents=subtotal,revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSE RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023'; END IF;
  END IF;
 END IF;
 RETURN maxinego_internal.billiards_session_snapshot(p_tenant,cfg.schedule,cfg.revision,v_now);
END; $fn$;

CREATE FUNCTION public.billiards_session_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.billiards_session_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.billiards_session_pilot(uuid,text,jsonb),maxinego_internal.billiards_session_pilot(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.billiards_session_pilot(uuid,text,jsonb),maxinego_internal.billiards_session_pilot(uuid,text,jsonb) TO authenticated;

-- Integración con 4A/4B: misma fila de bloqueo, sin cambiar otros caminos.
CREATE OR REPLACE FUNCTION maxinego_internal.billiards_guard_schedule_pilot()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.schedule IS DISTINCT FROM OLD.schedule AND (EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot s WHERE s.tenant_id=OLD.tenant_id AND s.closed_at IS NULL) OR EXISTS(
  SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
  WHERE r.tenant_id=OLD.tenant_id AND r.ends_at>clock_timestamp()
   AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,clock_timestamp()) IN ('pending','confirmed','arrived') AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id)
 )) THEN RAISE EXCEPTION 'Hay reservas vigentes; gestioná sus turnos antes de cambiar el horario' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION maxinego_internal.billiards_guard_table_pilot()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.enabled AND NOT NEW.enabled AND (EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot s WHERE s.tenant_id=OLD.tenant_id AND s.table_id=OLD.id AND s.closed_at IS NULL) OR EXISTS(
  SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
  WHERE r.tenant_id=OLD.tenant_id AND r.table_id=OLD.id AND r.ends_at>clock_timestamp()
   AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,clock_timestamp()) IN ('pending','confirmed','arrived') AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id)
 )) THEN RAISE EXCEPTION 'La mesa tiene reservas vigentes' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION maxinego_internal.billiards_reservation_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 actor uuid:=auth.uid(); cfg maxinego_internal.billiards_config_pilot%ROWTYPE; tbl maxinego_internal.billiards_tables_pilot%ROWTYPE;
 row_lock maxinego_internal.billiards_reservations_pilot%ROWTYPE;
 v_now timestamptz; today date; night_day date; day_cfg jsonb; duration int; start_min int; src text; req uuid;
 v_start timestamptz; v_end timestamptz; effective text; response jsonb; slots jsonb:='[]'::jsonb;
 min_start timestamptz; opening int; closing int; is_open boolean;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
 OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Billar no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','slots','create','receipt','verify','arrive','reject','cancel')
 OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';END IF;
 -- Serializa también con modificaciones de 4A. La hora se lee después del bloqueo.
 SELECT * INTO cfg FROM maxinego_internal.billiards_config_pilot WHERE tenant_id=p_tenant FOR UPDATE;
 IF cfg.tenant_id IS NULL THEN RAISE EXCEPTION 'Inicializá Billar primero' USING ERRCODE='22023'; END IF;
 v_now:=clock_timestamp();today:=(v_now AT TIME ZONE 'America/La_Paz')::date;
 IF p_action IN ('slots','create') THEN
   IF coalesce(p_input->>'night','') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce(p_input->>'duration','') NOT IN ('60','90','120')
    OR jsonb_typeof(p_input->'duration') IS DISTINCT FROM 'number'
    OR (p_input->>'source') IS NULL OR (p_input->>'source') NOT IN ('online','manual') THEN
    RAISE EXCEPTION 'Fecha, duración o canal inválido' USING ERRCODE='22023'; END IF;
   night_day:=(p_input->>'night')::date; duration:=(p_input->>'duration')::int; src:=p_input->>'source';
   IF night_day<today-1 OR night_day>today+7 THEN RAISE EXCEPTION 'Elegí una noche entre ayer y los próximos siete días' USING ERRCODE='22023'; END IF;
   SELECT * INTO tbl FROM maxinego_internal.billiards_tables_pilot WHERE tenant_id=p_tenant AND id=(p_input->>'table_id')::uuid AND enabled;
   IF tbl.id IS NULL THEN RAISE EXCEPTION 'Mesa no habilitada' USING ERRCODE='22023'; END IF;
   day_cfg:=cfg.schedule->(extract(isodow from night_day)::int-1);
   opening:=(day_cfg->>'open')::int;closing:=(day_cfg->>'close')::int;is_open:=(day_cfg->>'enabled')::boolean;
   min_start:=v_now+CASE WHEN src='online' THEN interval '30 minutes' ELSE interval '0 minutes' END;
   IF p_action='slots' AND is_open THEN
     SELECT coalesce(jsonb_agg(jsonb_build_object('start_minute',x.minute,'starts_at',x.start_at,'ends_at',x.end_at,'available',
       x.start_at>=min_start AND NOT maxinego_internal.billiards_game_overlap(p_tenant,tbl.id,x.start_at,x.end_at) AND NOT EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
        WHERE r.tenant_id=p_tenant AND r.table_id=tbl.id AND r.starts_at<x.end_at AND r.ends_at>x.start_at
          AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now) IN ('pending','confirmed','arrived') AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id))) ORDER BY x.minute),'[]'::jsonb)
     INTO slots FROM (
      SELECT m AS minute,(night_day+make_interval(mins=>m)) AT TIME ZONE 'America/La_Paz' start_at,
          (night_day+make_interval(mins=>m+duration)) AT TIME ZONE 'America/La_Paz' end_at
      FROM generate_series(opening,closing-duration,15) m
     ) x;
   ELSIF p_action='create' THEN
     IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(p_input->'start_minute') IS DISTINCT FROM 'number'
      OR coalesce(p_input->>'start_minute','') !~ '^[0-9]{1,4}$' OR jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Confirmá la reserva ficticia' USING ERRCODE='22023'; END IF;
     req:=(p_input->>'id')::uuid;start_min:=(p_input->>'start_minute')::int;
     SELECT * INTO row_lock FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant AND id=req;
     IF row_lock.id IS NOT NULL THEN
       IF row_lock.table_id<>tbl.id OR row_lock.night<>night_day OR row_lock.start_minute<>start_min OR row_lock.duration_minutes<>duration OR row_lock.source<>src THEN
         RAISE EXCEPTION 'Referencia ya utilizada para otro turno' USING ERRCODE='22023'; END IF;
     ELSE
       IF p_input->>'config_revision' IS DISTINCT FROM cfg.revision::text OR p_input->'rate_cents' IS DISTINCT FROM to_jsonb(tbl.rate_cents) THEN RAISE EXCEPTION 'Tarifa u horario cambió; consultá otra vez' USING ERRCODE='40001'; END IF;
       IF NOT is_open OR start_min<opening OR start_min+duration>closing OR start_min%15<>0 THEN RAISE EXCEPTION 'Turno fuera del horario' USING ERRCODE='22023'; END IF;
       v_start:=(night_day+make_interval(mins=>start_min)) AT TIME ZONE 'America/La_Paz';v_end:=v_start+make_interval(mins=>duration);
       IF v_start<min_start OR maxinego_internal.billiards_game_overlap(p_tenant,tbl.id,v_start,v_end) OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
        WHERE r.tenant_id=p_tenant AND r.table_id=tbl.id AND r.starts_at<v_end AND r.ends_at>v_start
          AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now) IN ('pending','confirmed','arrived') AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id)) THEN
         RAISE EXCEPTION 'Turno ya no disponible' USING ERRCODE='40001'; END IF;
       IF (SELECT count(*) FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant)>=250 THEN RAISE EXCEPTION 'Límite del piloto alcanzado' USING ERRCODE='22023';END IF;
       INSERT INTO maxinego_internal.billiards_reservations_pilot(tenant_id,id,table_id,table_name,night,start_minute,duration_minutes,starts_at,ends_at,rate_cents,quoted_cents,source,status,created_at,payment_due_at,arrival_due_at,receipt_at,deposit_verified_at,created_by,updated_by,updated_at)
        VALUES(p_tenant,req,tbl.id,tbl.name,night_day,start_min,duration,v_start,v_end,tbl.rate_cents,round(tbl.rate_cents*duration/60.0)::int,src,CASE WHEN src='manual' THEN 'confirmed' ELSE 'pending' END,
          v_now,v_now+interval '30 minutes',v_start+interval '30 minutes',CASE WHEN src='manual' THEN v_now ELSE NULL END,CASE WHEN src='manual' THEN v_now ELSE NULL END,actor,actor,v_now);
     END IF;
   END IF;
 ELSIF p_action<>'read' THEN
   IF jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirmá la operación ficticia' USING ERRCODE='22023'; END IF;
   SELECT * INTO row_lock FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant AND id=(p_input->>'id')::uuid;
   IF row_lock.id IS NULL OR p_input->>'revision' IS DISTINCT FROM row_lock.revision::text THEN RAISE EXCEPTION 'Reserva cambió; actualizá' USING ERRCODE='40001'; END IF;
   effective:=maxinego_internal.billiards_reservation_effective(row_lock.status,row_lock.payment_due_at,row_lock.arrival_due_at,v_now);
   IF p_action='receipt' AND effective='pending' AND row_lock.receipt_at IS NULL THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET receipt_at=v_now WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='verify' AND effective='pending' AND row_lock.receipt_at IS NOT NULL THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET deposit_verified_at=v_now,status='confirmed' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='arrive' AND effective='confirmed' AND v_now>=row_lock.starts_at THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET arrived_at=v_now,status='arrived' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='reject' AND effective='pending' THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET status='rejected' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='cancel' AND effective='confirmed' THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET status='cancelled' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSE RAISE EXCEPTION 'Operación no disponible para el estado actual' USING ERRCODE='22023'; END IF;
   UPDATE maxinego_internal.billiards_reservations_pilot SET revision=gen_random_uuid(),updated_at=v_now,updated_by=actor WHERE tenant_id=p_tenant AND id=row_lock.id;
 END IF;
 -- Los nombres y montos históricos se congelan; nunca se envía identidad de operador.
 SELECT jsonb_build_object('now',v_now,'today',today,'config_revision',cfg.revision,
 'tables',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'rate_cents',t.rate_cents,'enabled',t.enabled) ORDER BY t.table_no) FROM maxinego_internal.billiards_tables_pilot t WHERE t.tenant_id=p_tenant),'[]'::jsonb),
 'reservations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'revision',r.revision,'table_id',r.table_id,'table_name',r.table_name,'night',r.night,'start_minute',r.start_minute,'duration',r.duration_minutes,'starts_at',r.starts_at,'ends_at',r.ends_at,'rate_cents',r.rate_cents,'quoted_cents',r.quoted_cents,'source',r.source,'status',maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now),'created_at',r.created_at,'payment_due_at',r.payment_due_at,'arrival_due_at',r.arrival_due_at,'receipt_at',r.receipt_at,'deposit_verified_at',r.deposit_verified_at,'arrived_at',r.arrived_at,'game_closed',maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id)) ORDER BY r.starts_at,r.id) FROM maxinego_internal.billiards_reservations_pilot r WHERE r.tenant_id=p_tenant),'[]'::jsonb),
 'slots',slots) INTO response;
 RETURN response;
END; $fn$;
