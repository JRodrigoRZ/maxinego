-- Salud 1A: reserva el sexto rubro, sin habilitar altas reales.
-- Agenda administrativa exclusivamente sintética dentro del Laboratorio.
-- No se crean ni modifican tiendas, citas comerciales, productos o clientes.
SET LOCAL lock_timeout='4s';
ALTER TYPE public.store_type ADD VALUE IF NOT EXISTS 'salud';

CREATE FUNCTION maxinego_internal.guard_salud_store_type_pilot()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF NEW.store_type::text='salud' THEN
   RAISE EXCEPTION 'Salud está reservado al piloto del Laboratorio; el alta real no está disponible' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.guard_salud_store_type_pilot() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER stores_guard_salud_type_pilot BEFORE INSERT OR UPDATE OF store_type ON public.stores
FOR EACH ROW EXECUTE FUNCTION maxinego_internal.guard_salud_store_type_pilot();

CREATE TABLE maxinego_internal.salud_appointments_pilot (
 tenant_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE
  CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 id uuid NOT NULL,
 patient_no integer GENERATED ALWAYS AS IDENTITY CHECK(patient_no>0),
 specialty text NOT NULL CHECK(specialty IN ('nut','den','med','est')),
 date date NOT NULL CHECK(extract(isodow FROM date) BETWEEN 1 AND 5),
 start_minute smallint NOT NULL CHECK(start_minute%30=0),
 duration_minutes smallint GENERATED ALWAYS AS (CASE WHEN specialty IN ('nut','est') THEN 45 ELSE 30 END) STORED,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected','arrived','attended','absent')),
 identity_verified boolean NOT NULL DEFAULT false,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,patient_no),
 CHECK ((start_minute>=540 AND start_minute+duration_minutes<=720) OR
        (start_minute>=840 AND start_minute+duration_minutes<=1080)),
 CHECK (identity_verified=(status IN ('arrived','attended')))
);
CREATE INDEX salud_appointments_pilot_slots ON maxinego_internal.salud_appointments_pilot(tenant_id,date,specialty,start_minute) WHERE status<>'rejected';
ALTER TABLE maxinego_internal.salud_appointments_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE maxinego_internal.salud_appointments_pilot FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE maxinego_internal.salud_appointments_pilot_patient_no_seq FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.salud_agenda_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 actor uuid:=auth.uid();
 today date:=(clock_timestamp() AT TIME ZONE 'America/La_Paz')::date;
 a maxinego_internal.salud_appointments_pilot%ROWTYPE;
 appointment_id uuid; day_requested date; sid text; mins int; dur int;
 target text; sim_role text; allowed boolean;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
 OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
    RAISE EXCEPTION 'Salud no autorizado' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.stores WHERE id=p_tenant AND status::text='inactivo')
 THEN RAISE EXCEPTION 'El piloto requiere el Laboratorio inactivo' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','create','transition','reschedule')
 OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
   RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';
 END IF;
 IF p_action='read' THEN
   IF p_input<>'{}'::jsonb THEN RAISE EXCEPTION 'Entrada inválida' USING ERRCODE='22023'; END IF;
 ELSE
   -- Serializa únicamente la agenda sintética, no la agenda pública ni otros módulos.
   PERFORM pg_advisory_xact_lock(230123,1201);
   PERFORM 1 FROM public.stores WHERE id=p_tenant AND status::text='inactivo' FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Laboratorio no disponible' USING ERRCODE='42501'; END IF;
   IF jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' OR coalesce(p_input->>'id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
   THEN RAISE EXCEPTION 'Referencia inválida' USING ERRCODE='22023'; END IF;
   appointment_id:=(p_input->>'id')::uuid;
   SELECT * INTO a FROM maxinego_internal.salud_appointments_pilot WHERE tenant_id=p_tenant AND id=appointment_id FOR UPDATE;
   IF p_action='create' THEN
     IF p_input-ARRAY['id','specialty','date','start_minute']<>'{}'::jsonb OR
       jsonb_typeof(p_input->'specialty') IS DISTINCT FROM 'string' OR coalesce(p_input->>'specialty','') NOT IN ('nut','den','med','est')
     THEN RAISE EXCEPTION 'Solo especialidades y datos ficticios predefinidos' USING ERRCODE='22023'; END IF;
     sid:=p_input->>'specialty';
   ELSE
     IF a.id IS NULL OR p_input->>'revision' IS DISTINCT FROM a.revision::text THEN
       RAISE EXCEPTION 'Cita modificada; actualizá antes de repetir' USING ERRCODE='40001';
     END IF;
     sid:=a.specialty;
   END IF;
   IF p_action IN ('create','reschedule') THEN
     IF p_action='reschedule' AND (p_input-ARRAY['id','revision','date','start_minute','mode']<>'{}'::jsonb OR p_input->>'mode' IS DISTINCT FROM 'reception' OR a.status NOT IN ('pending','confirmed')) THEN
       RAISE EXCEPTION 'No es posible reprogramar esta cita' USING ERRCODE='22023'; END IF;
     IF jsonb_typeof(p_input->'date') IS DISTINCT FROM 'string' OR coalesce(p_input->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
       OR jsonb_typeof(p_input->'start_minute') IS DISTINCT FROM 'number' OR coalesce(p_input->>'start_minute','') !~ '^[0-9]{1,4}$' THEN
       RAISE EXCEPTION 'Fecha u horario inválidos' USING ERRCODE='22023'; END IF;
     day_requested:=(p_input->>'date')::date; mins:=(p_input->>'start_minute')::int;
     dur:=CASE WHEN sid IN ('nut','est') THEN 45 ELSE 30 END;
     IF day_requested<today OR day_requested>today+30 OR extract(isodow FROM day_requested) NOT BETWEEN 1 AND 5
       OR mins%30<>0 OR NOT((mins>=540 AND mins+dur<=720) OR (mins>=840 AND mins+dur<=1080))
     THEN RAISE EXCEPTION 'Horario fuera de la agenda de prueba' USING ERRCODE='22023'; END IF;
     IF p_action='create' AND a.id IS NOT NULL THEN
       IF a.specialty IS DISTINCT FROM sid OR a.date IS DISTINCT FROM day_requested OR a.start_minute IS DISTINCT FROM mins THEN
         RAISE EXCEPTION 'Referencia de prueba ya utilizada' USING ERRCODE='22023'; END IF;
       -- Reintento idempotente: no modificar estado, identidad ni crear duplicado.
     ELSE
       IF EXISTS(SELECT 1 FROM maxinego_internal.salud_appointments_pilot r WHERE r.tenant_id=p_tenant AND r.specialty=sid AND r.date=day_requested
         AND r.id<>appointment_id AND r.status<>'rejected' AND mins<r.start_minute+r.duration_minutes AND mins+dur>r.start_minute)
       THEN RAISE EXCEPTION 'Horario ocupado para este profesional' USING ERRCODE='22023'; END IF;
       IF p_action='create' THEN
         IF (SELECT count(*) FROM maxinego_internal.salud_appointments_pilot WHERE tenant_id=p_tenant)>=250 THEN
           RAISE EXCEPTION 'Límite de 250 citas de prueba; solicitá revisión del Laboratorio' USING ERRCODE='22023'; END IF;
         INSERT INTO maxinego_internal.salud_appointments_pilot(tenant_id,id,specialty,date,start_minute,updated_by)
           VALUES(p_tenant,appointment_id,sid,day_requested,mins,actor);
       ELSE
         UPDATE maxinego_internal.salud_appointments_pilot SET date=day_requested,start_minute=mins,revision=gen_random_uuid(),updated_at=now(),updated_by=actor
           WHERE tenant_id=p_tenant AND id=appointment_id;
       END IF;
     END IF;
   ELSE
     IF p_input-ARRAY['id','revision','target','mode','identity_verified']<>'{}'::jsonb THEN
       RAISE EXCEPTION 'Entrada inválida' USING ERRCODE='22023'; END IF;
     target:=p_input->>'target'; sim_role:=p_input->>'mode';
     IF jsonb_typeof(p_input->'identity_verified') IS DISTINCT FROM 'boolean' THEN
       RAISE EXCEPTION 'La verificación ficticia debe ser explícita' USING ERRCODE='22023'; END IF;
     allowed:=coalesce(
       (sim_role='reception' AND a.status='pending' AND target IN ('confirmed','rejected') AND p_input->'identity_verified'='false'::jsonb)
       OR (sim_role='reception' AND a.status='confirmed' AND target='arrived' AND p_input->'identity_verified'='true'::jsonb)
       OR (sim_role='reception' AND a.status='confirmed' AND target='absent' AND p_input->'identity_verified'='false'::jsonb)
       OR (sim_role='professional' AND a.status='arrived' AND target='attended' AND a.identity_verified AND p_input->'identity_verified'='true'::jsonb)
       ,false);
     IF NOT allowed THEN RAISE EXCEPTION 'Transición de prueba no permitida' USING ERRCODE='22023'; END IF;
     UPDATE maxinego_internal.salud_appointments_pilot SET status=target,identity_verified=(target IN ('arrived','attended')),revision=gen_random_uuid(),updated_at=now(),updated_by=actor
       WHERE tenant_id=p_tenant AND id=appointment_id;
   END IF;
 END IF;
 -- Solo números ficticios y referencias de esta agenda. Sin nombres, teléfono,
 -- correo, historias clínicas, ni identificadores de clientes comerciales.
 RETURN jsonb_build_object('today',today,'appointments',coalesce(
   (SELECT jsonb_agg(jsonb_build_object('id',id,'patient_no',patient_no,'specialty',specialty,'date',date,'start_minute',start_minute,'duration_minutes',duration_minutes,'status',status,'identity_verified',identity_verified,'revision',revision) ORDER BY date,start_minute,patient_no)
    FROM maxinego_internal.salud_appointments_pilot WHERE tenant_id=p_tenant), '[]'::jsonb));
END;
$fn$;

CREATE FUNCTION public.salud_agenda_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.salud_agenda_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.salud_agenda_pilot(uuid,text,jsonb),maxinego_internal.salud_agenda_pilot(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.salud_agenda_pilot(uuid,text,jsonb),maxinego_internal.salud_agenda_pilot(uuid,text,jsonb) TO authenticated;
