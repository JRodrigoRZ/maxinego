-- Billar 4B: reservas y anticipos exclusivamente simulados dentro del Laboratorio.
-- Sin endpoint público anónimo, datos personales, cobros, citas ni pedidos reales.
SET LOCAL lock_timeout='3s';

CREATE TABLE maxinego_internal.billiards_reservations_pilot (
 tenant_id uuid NOT NULL CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 id uuid NOT NULL, table_id uuid NOT NULL,
 table_name text NOT NULL CHECK(char_length(table_name) BETWEEN 2 AND 40),
 night date NOT NULL, start_minute smallint NOT NULL CHECK(start_minute BETWEEN 0 AND 2865 AND start_minute%15=0),
 duration_minutes smallint NOT NULL CHECK(duration_minutes IN (60,90,120)),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 rate_cents integer NOT NULL CHECK(rate_cents BETWEEN 100 AND 100000),
 quoted_cents integer NOT NULL CHECK(quoted_cents>=rate_cents),
 source text NOT NULL CHECK(source IN ('online','manual')),
 status text NOT NULL CHECK(status IN ('pending','confirmed','arrived','rejected','cancelled')),
 created_at timestamptz NOT NULL, payment_due_at timestamptz NOT NULL, arrival_due_at timestamptz NOT NULL,
 receipt_at timestamptz, deposit_verified_at timestamptz, arrived_at timestamptz,
 revision uuid NOT NULL DEFAULT gen_random_uuid(), created_by uuid NOT NULL, updated_by uuid NOT NULL, updated_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,table_id) REFERENCES maxinego_internal.billiards_tables_pilot(tenant_id,id) ON DELETE CASCADE,
 CHECK(ends_at=starts_at+make_interval(mins=>duration_minutes)),
 CHECK(payment_due_at=created_at+interval '30 minutes' AND arrival_due_at=starts_at+interval '30 minutes'),
 CHECK(status NOT IN ('confirmed','arrived') OR deposit_verified_at IS NOT NULL),
 CHECK((status='arrived')=(arrived_at IS NOT NULL))
);
CREATE INDEX billiards_reservations_table_time_pilot ON maxinego_internal.billiards_reservations_pilot(tenant_id,table_id,starts_at,ends_at);
ALTER TABLE maxinego_internal.billiards_reservations_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.billiards_reservations_pilot FROM PUBLIC,anon,authenticated,service_role;

-- Los vencimientos son efectivos por reloj del servidor, sin depender del navegador
-- ni de una tarea programada. El depósito de los no presentados queda en revisión.
CREATE FUNCTION maxinego_internal.billiards_reservation_effective(p_status text,p_payment_due timestamptz,p_arrival_due timestamptz,p_now timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_status='pending' AND p_now>=p_payment_due THEN 'expired'
 WHEN p_status='confirmed' AND p_now>=p_arrival_due THEN 'no_show' ELSE p_status END
$$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_reservation_effective(text,timestamptz,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- Ante un turno vigente, evitar que el editor 4A cambie su horario o deshabilite su mesa.
-- Ambas operaciones y la reserva serializan por la misma fila de configuración.
CREATE FUNCTION maxinego_internal.billiards_guard_schedule_pilot()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.schedule IS DISTINCT FROM OLD.schedule AND EXISTS(
  SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
  WHERE r.tenant_id=OLD.tenant_id AND r.ends_at>clock_timestamp()
   AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,clock_timestamp()) IN ('pending','confirmed','arrived')
 ) THEN RAISE EXCEPTION 'Hay reservas vigentes; gestioná sus turnos antes de cambiar el horario' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE FUNCTION maxinego_internal.billiards_guard_table_pilot()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.enabled AND NOT NEW.enabled AND EXISTS(
  SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
  WHERE r.tenant_id=OLD.tenant_id AND r.table_id=OLD.id AND r.ends_at>clock_timestamp()
   AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,clock_timestamp()) IN ('pending','confirmed','arrived')
 ) THEN RAISE EXCEPTION 'La mesa tiene reservas vigentes' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_guard_schedule_pilot(),maxinego_internal.billiards_guard_table_pilot() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER billiards_guard_schedule_pilot BEFORE UPDATE OF schedule ON maxinego_internal.billiards_config_pilot FOR EACH ROW EXECUTE FUNCTION maxinego_internal.billiards_guard_schedule_pilot();
CREATE TRIGGER billiards_guard_table_pilot BEFORE UPDATE OF enabled ON maxinego_internal.billiards_tables_pilot FOR EACH ROW EXECUTE FUNCTION maxinego_internal.billiards_guard_table_pilot();

CREATE FUNCTION maxinego_internal.billiards_reservation_pilot(p_tenant uuid,p_action text,p_input jsonb)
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
       x.start_at>=min_start AND NOT EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
        WHERE r.tenant_id=p_tenant AND r.table_id=tbl.id AND r.starts_at<x.end_at AND r.ends_at>x.start_at
          AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now) IN ('pending','confirmed','arrived'))) ORDER BY x.minute),'[]'::jsonb)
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
       IF v_start<min_start OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
        WHERE r.tenant_id=p_tenant AND r.table_id=tbl.id AND r.starts_at<v_end AND r.ends_at>v_start
          AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now) IN ('pending','confirmed','arrived')) THEN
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
 'reservations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'revision',r.revision,'table_id',r.table_id,'table_name',r.table_name,'night',r.night,'start_minute',r.start_minute,'duration',r.duration_minutes,'starts_at',r.starts_at,'ends_at',r.ends_at,'rate_cents',r.rate_cents,'quoted_cents',r.quoted_cents,'source',r.source,'status',maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now),'created_at',r.created_at,'payment_due_at',r.payment_due_at,'arrival_due_at',r.arrival_due_at,'receipt_at',r.receipt_at,'deposit_verified_at',r.deposit_verified_at,'arrived_at',r.arrived_at) ORDER BY r.starts_at,r.id) FROM maxinego_internal.billiards_reservations_pilot r WHERE r.tenant_id=p_tenant),'[]'::jsonb),
 'slots',slots) INTO response;
 RETURN response;
END; $fn$;
CREATE FUNCTION public.billiards_reservation_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.billiards_reservation_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.billiards_reservation_pilot(uuid,text,jsonb),maxinego_internal.billiards_reservation_pilot(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.billiards_reservation_pilot(uuid,text,jsonb),maxinego_internal.billiards_reservation_pilot(uuid,text,jsonb) TO authenticated;
