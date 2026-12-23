-- Billar 4A: configuración privada del Laboratorio. No publica reservas,
-- pedidos, disponibilidad ni cobros. No cambia tipos de comercio, agendas o planes.
SET LOCAL lock_timeout='3s';

CREATE FUNCTION maxinego_internal.billiards_week_valid(p_week jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $fn$
DECLARE j jsonb; nxt jsonb; i int; op int; cl int;
BEGIN
 IF jsonb_typeof(p_week) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(p_week)<>7 THEN RETURN false; END IF;
 FOR i IN 0..6 LOOP
   j:=p_week->i;
   IF jsonb_typeof(j) IS DISTINCT FROM 'object' OR (j-'day'-'enabled'-'open'-'close')<>'{}'::jsonb
      OR j->'day' IS DISTINCT FROM to_jsonb(i) OR jsonb_typeof(j->'enabled') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(j->'open') IS DISTINCT FROM 'number' OR coalesce(j->>'open','') !~ '^[0-9]{1,4}$'
      OR jsonb_typeof(j->'close') IS DISTINCT FROM 'number' OR coalesce(j->>'close','') !~ '^[0-9]{1,4}$'
   THEN RETURN false; END IF;
   op:=(j->>'open')::int; cl:=(j->>'close')::int;
   IF op<0 OR op>=1440 OR cl<=op OR cl>op+1440 OR op%15<>0 OR cl%15<>0 THEN RETURN false; END IF;
 END LOOP;
 -- Una noche que cruza las 00:00 jamás se superpone con el día siguiente,
 -- también domingo -> lunes. Los intervalos adyacentes son válidos.
 FOR i IN 0..6 LOOP
   j:=p_week->i; nxt:=p_week->((i+1)%7);
   IF (j->>'enabled')::boolean AND (nxt->>'enabled')::boolean
     AND (j->>'close')::int > 1440+(nxt->>'open')::int THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_week_valid(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE maxinego_internal.billiards_config_pilot (
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE
   CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 schedule jsonb NOT NULL CHECK(maxinego_internal.billiards_week_valid(schedule) IS TRUE),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid NOT NULL
);
CREATE TABLE maxinego_internal.billiards_tables_pilot (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.billiards_config_pilot(tenant_id) ON DELETE CASCADE
   CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 table_no smallint NOT NULL CHECK(table_no BETWEEN 1 AND 12),
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 40 AND name=btrim(name) AND name !~ '[[:cntrl:]]'),
 rate_cents integer NOT NULL CHECK(rate_cents BETWEEN 100 AND 100000),
 enabled boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,table_no)
);
CREATE UNIQUE INDEX billiards_tables_name_pilot ON maxinego_internal.billiards_tables_pilot(tenant_id,lower(name));
ALTER TABLE maxinego_internal.billiards_config_pilot ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.billiards_tables_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.billiards_config_pilot,maxinego_internal.billiards_tables_pilot FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.billiards_configuration_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); cfg maxinego_internal.billiards_config_pilot%ROWTYPE;
 room_no int; room_name text; rate int; enabled_value boolean; table_id uuid; changed int;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
   OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
   RAISE EXCEPTION 'Billar no autorizado' USING ERRCODE='42501';
 END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','init','save_schedule','add_table','update_table')
    OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';
 END IF;
 IF p_action='init' THEN
   IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirmá el piloto' USING ERRCODE='22023'; END IF;
   -- Sin mesas ficticias precargadas; todos los días cerrados hasta configurar.
   INSERT INTO maxinego_internal.billiards_config_pilot(tenant_id,schedule,updated_by)
     SELECT p_tenant,jsonb_agg(jsonb_build_object('day',d,'enabled',false,'open',900,'close',1620) ORDER BY d),actor
     FROM generate_series(0,6) d ON CONFLICT(tenant_id) DO NOTHING;
 ELSIF p_action<>'read' THEN
   SELECT * INTO cfg FROM maxinego_internal.billiards_config_pilot WHERE tenant_id=p_tenant FOR UPDATE;
   IF cfg.tenant_id IS NULL OR p_input->>'revision' IS DISTINCT FROM cfg.revision::text THEN
     RAISE EXCEPTION 'Configuración cambió; actualizá antes de guardar' USING ERRCODE='40001';
   END IF;
   IF p_action='save_schedule' THEN
     IF maxinego_internal.billiards_week_valid(p_input->'schedule') IS NOT TRUE THEN RAISE EXCEPTION 'Horario semanal inválido o solapado' USING ERRCODE='22023'; END IF;
     UPDATE maxinego_internal.billiards_config_pilot SET schedule=p_input->'schedule' WHERE tenant_id=p_tenant;
   ELSE
     IF jsonb_typeof(p_input->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(p_input->'rate_cents') IS DISTINCT FROM 'number'
        OR coalesce(p_input->>'rate_cents','') !~ '^[0-9]{1,6}$'
        OR jsonb_typeof(p_input->'enabled') IS DISTINCT FROM 'boolean' THEN
       RAISE EXCEPTION 'Datos de mesa inválidos' USING ERRCODE='22023';
     END IF;
     room_name:=btrim(p_input->>'name'); rate:=(p_input->>'rate_cents')::int; enabled_value:=(p_input->>'enabled')::boolean;
     IF char_length(room_name) NOT BETWEEN 2 AND 40 OR room_name ~ '[[:cntrl:]]' OR rate NOT BETWEEN 100 AND 100000 THEN
       RAISE EXCEPTION 'Nombre o tarifa inválidos' USING ERRCODE='22023';
     END IF;
     IF p_action='add_table' THEN
       SELECT coalesce(max(table_no),0)+1 INTO room_no FROM maxinego_internal.billiards_tables_pilot WHERE tenant_id=p_tenant;
       IF room_no>12 THEN RAISE EXCEPTION 'Máximo 12 mesas en el piloto' USING ERRCODE='22023'; END IF;
       INSERT INTO maxinego_internal.billiards_tables_pilot(tenant_id,table_no,name,rate_cents,enabled,updated_by)
         VALUES(p_tenant,room_no,room_name,rate,enabled_value,actor);
     ELSE
       IF jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Mesa inválida' USING ERRCODE='22023'; END IF;
       table_id:=(p_input->>'id')::uuid;
       UPDATE maxinego_internal.billiards_tables_pilot SET name=room_name,rate_cents=rate,enabled=enabled_value,updated_by=actor,updated_at=now()
         WHERE tenant_id=p_tenant AND id=table_id;
       GET DIAGNOSTICS changed=ROW_COUNT;
       IF changed<>1 THEN RAISE EXCEPTION 'Mesa inexistente' USING ERRCODE='22023'; END IF;
     END IF;
   END IF;
   UPDATE maxinego_internal.billiards_config_pilot SET revision=gen_random_uuid(),updated_at=now(),updated_by=actor WHERE tenant_id=p_tenant;
 END IF;
 -- Un solo snapshot de configuración, sin identidad de los operadores.
 RETURN COALESCE((SELECT jsonb_build_object('config',jsonb_build_object('schedule',c.schedule,'revision',c.revision,'updated_at',c.updated_at),
    'tables',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'table_no',t.table_no,'name',t.name,'rate_cents',t.rate_cents,'enabled',t.enabled) ORDER BY t.table_no)
      FROM maxinego_internal.billiards_tables_pilot t WHERE t.tenant_id=c.tenant_id),'[]'::jsonb))
   FROM maxinego_internal.billiards_config_pilot c WHERE c.tenant_id=p_tenant),jsonb_build_object('config',NULL,'tables','[]'::jsonb));
END;
$fn$;

CREATE FUNCTION public.billiards_configuration_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.billiards_configuration_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.billiards_configuration_pilot(uuid,text,jsonb),maxinego_internal.billiards_configuration_pilot(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.billiards_configuration_pilot(uuid,text,jsonb),maxinego_internal.billiards_configuration_pilot(uuid,text,jsonb) TO authenticated;
