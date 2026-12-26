-- Clinical foundation: same CentralBo; separate from the fictitious pilot.
-- No real patient records, no unlocked centre, no automatic clinic activation.
SET LOCAL lock_timeout='4s';
DO $$ BEGIN
 IF to_regclass('salud_private.pilot_protection') IS NULL OR to_regclass('maxinego_internal.salud_agenda_release') IS NULL THEN
  RAISE EXCEPTION 'Salud pilot protection and agenda required';
 END IF;
END $$;
CREATE SCHEMA salud_real_private;
REVOKE ALL ON SCHEMA salud_real_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA salud_real_private TO authenticated;
CREATE TABLE salud_real_private.centres(
 centre_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE RESTRICT,
 prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 prepared_by uuid NOT NULL REFERENCES auth.users(id),
 clinical_reviewed_at timestamptz,recovery_reviewed_at timestamptz,
 privacy_version text CHECK(privacy_version IS NULL OR length(btrim(privacy_version)) BETWEEN 1 AND 100),
 locked boolean NOT NULL DEFAULT true CHECK(locked), -- foundation cannot unlock
 CHECK(centre_id NOT IN ('87ca8cfb-2597-4cd3-9bd2-b75530c2ca12','89a85262-e878-4367-b9c3-a77002301627'))
);
CREATE TABLE salud_real_private.staff(
 centre_id uuid NOT NULL REFERENCES salud_real_private.centres(centre_id) ON DELETE RESTRICT,
 user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
 role text NOT NULL CHECK(role IN ('reception','professional')),
 specialty text,professional_id uuid REFERENCES public.professionals(id) ON DELETE RESTRICT,
 active boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((role='reception' AND specialty IS NULL AND professional_id IS NULL) OR
 (role='professional' AND specialty IS NOT NULL AND specialty IN ('nut','den','med','est') AND professional_id IS NOT NULL)),
 PRIMARY KEY(centre_id,user_id),UNIQUE(centre_id,professional_id)
);
CREATE TABLE salud_real_private.control_audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 centre_id uuid NOT NULL REFERENCES salud_real_private.centres(centre_id),
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 operation text NOT NULL CHECK(operation IN ('prepare','lock')),happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE salud_real_private.centres ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.control_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA salud_real_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA salud_real_private FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION salud_real_private.staff_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.user_id,OLD.centre_id,OLD.role,OLD.specialty,OLD.professional_id)
  IS DISTINCT FROM (NEW.user_id,NEW.centre_id,NEW.role,NEW.specialty,NEW.professional_id) THEN
  RAISE EXCEPTION 'Identidad clínica intransferible' USING ERRCODE='42501';
 END IF;
 -- Deactivation always allowed for an unchanged identity.
 IF TG_OP='UPDATE' AND NOT NEW.active THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.store_users m WHERE m.user_id=NEW.user_id AND m.is_active)
 OR EXISTS(SELECT 1 FROM salud_private.members m WHERE m.user_id=NEW.user_id)
 OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=NEW.user_id AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now()))
 OR (NEW.professional_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.professionals f WHERE f.id=NEW.professional_id AND f.tenant_id=NEW.centre_id AND f.is_active))
 THEN RAISE EXCEPTION 'Cuenta o profesional no elegible' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION salud_real_private.staff_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER real_staff_guard BEFORE INSERT OR UPDATE ON salud_real_private.staff FOR EACH ROW EXECUTE FUNCTION salud_real_private.staff_guard();
CREATE FUNCTION salud_real_private.immutable_audit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'Registro de control inmutable' USING ERRCODE='42501'; END $$;
REVOKE ALL ON FUNCTION salud_real_private.immutable_audit() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER clinical_control_audit_immutable BEFORE UPDATE OR DELETE ON salud_real_private.control_audit FOR EACH ROW EXECUTE FUNCTION salud_real_private.immutable_audit();
CREATE FUNCTION salud_real_private.strong_actor() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); claims jsonb:=auth.jwt(); sid uuid;
BEGIN
 IF actor IS NULL OR claims->>'aal' IS DISTINCT FROM 'aal2' OR
 NOT coalesce(claims->>'session_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
 THEN RETURN NULL; END IF;
 sid:=(claims->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.users u JOIN auth.sessions s ON s.user_id=u.id
 WHERE u.id=actor AND s.id=sid AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
 AND (s.not_after IS NULL OR s.not_after>now())) THEN RETURN NULL; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION salud_real_private.strong_actor() FROM PUBLIC,anon,authenticated,service_role;
-- Only strong authenticated SuperAdmin may prepare/lock a specific centre. No data plane.
CREATE FUNCTION salud_real_private.control(c uuid,op text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=salud_real_private.strong_actor(); s public.stores%rowtype; cfg salud_real_private.centres%rowtype;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Acceso denegado' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.stores WHERE id=c FOR UPDATE;
 IF NOT FOUND OR s.store_type::text<>'salud' OR c IN ('87ca8cfb-2597-4cd3-9bd2-b75530c2ca12','89a85262-e878-4367-b9c3-a77002301627') OR s.slug='centro-salud-demo-no-contactar'
 THEN RAISE EXCEPTION 'Centro no elegible' USING ERRCODE='42501'; END IF;
 IF op='prepare' THEN
 IF maxinego_internal.salud_agenda_state(c) NOT IN ('enabled_private','enabled_active') THEN RAISE EXCEPTION 'Agenda no autorizada' USING ERRCODE='22023'; END IF;
 INSERT INTO salud_real_private.centres(centre_id,prepared_by) VALUES(c,actor) ON CONFLICT(centre_id) DO NOTHING;
 IF FOUND THEN INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(c,actor,'prepare'); END IF;
 ELSIF op='lock' THEN
 UPDATE salud_real_private.centres SET locked=true WHERE centre_id=c;
 IF FOUND THEN INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(c,actor,'lock'); END IF;
 ELSIF op IS DISTINCT FROM 'read' THEN RAISE EXCEPTION 'Operación de clínica no autorizada' USING ERRCODE='42501';
 END IF;
 SELECT * INTO cfg FROM salud_real_private.centres WHERE centre_id=c;
 RETURN jsonb_build_object('prepared',cfg.centre_id IS NOT NULL,'locked',true,'clinical_reviewed',cfg.clinical_reviewed_at IS NOT NULL,'recovery_reviewed',cfg.recovery_reviewed_at IS NOT NULL,'privacy_reviewed',cfg.privacy_version IS NOT NULL);
END $$;
REVOKE ALL ON FUNCTION salud_real_private.control(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION salud_real_private.control(uuid,text) TO authenticated;
CREATE FUNCTION public.salud_clinical_control(p_centre uuid,p_operation text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT salud_real_private.control(p_centre,p_operation) $$;
REVOKE ALL ON FUNCTION public.salud_clinical_control(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.salud_clinical_control(uuid,text) TO authenticated;
