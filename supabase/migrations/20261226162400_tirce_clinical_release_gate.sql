-- Staged release mechanism; applying this migration opens no centre.
SET LOCAL lock_timeout='4s';
ALTER TABLE salud_real_private.centres
 ADD COLUMN clinical_reviewed_by uuid REFERENCES auth.users(id),
 ADD COLUMN recovery_reviewed_by uuid REFERENCES auth.users(id),
 ADD COLUMN recovery_evidence_sha256 text CHECK(recovery_evidence_sha256 IS NULL OR recovery_evidence_sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE salud_real_private.centres DROP CONSTRAINT centres_locked_check;
ALTER TABLE salud_real_private.centres ADD CONSTRAINT centres_locked_check CHECK(
 locked OR (centre_id='9e371582-a1a4-4bcf-bc8a-f389906c51a8' AND solo_practice
 AND clinical_reviewed_at IS NOT NULL AND clinical_reviewed_by IS NOT NULL
 AND privacy_version IS NOT DISTINCT FROM 'TIRCE-SALUD-PRIV-1' AND recovery_reviewed_at IS NOT NULL
 AND recovery_reviewed_by IS NOT NULL AND recovery_evidence_sha256 IS NOT NULL));
ALTER TABLE salud_real_private.control_audit DROP CONSTRAINT control_audit_operation_check;
ALTER TABLE salud_real_private.control_audit ADD CONSTRAINT control_audit_operation_check CHECK(
 operation IN ('prepare','lock','assign_staff','staff_mfa_verified','clinical_review','recovery_review','open'));
CREATE FUNCTION salud_real_private.tirce_clinical_release(c uuid,op text,confirmation text,evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='4s' AS $$
DECLARE t constant uuid:='9e371582-a1a4-4bcf-bc8a-f389906c51a8';
 prof constant uuid:='1f301142-0ca8-4f3b-84b0-832f52c01259';
 actor uuid:=salud_real_private.strong_actor(); administrator boolean; cfg salud_real_private.centres%rowtype; m salud_real_private.staff%rowtype;
BEGIN
 IF actor IS NULL OR c IS DISTINCT FROM t OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=actor AND f.status::text='verified' AND f.factor_type::text='totp')
 THEN RAISE EXCEPTION 'Acceso denegado' USING ERRCODE='42501'; END IF;
 administrator:=maxinego_internal.is_superadmin() IS TRUE;
 SELECT * INTO cfg FROM salud_real_private.centres g WHERE g.centre_id=t FOR UPDATE;
 IF NOT FOUND OR NOT cfg.solo_practice THEN RAISE EXCEPTION 'Centro no elegible' USING ERRCODE='42501'; END IF;
 SELECT * INTO m FROM salud_real_private.staff h WHERE h.centre_id=t AND h.role='professional' AND h.specialty='nut' AND h.professional_id=prof AND h.assigned_by IS NOT NULL FOR UPDATE;
 IF NOT administrator AND (m.user_id IS DISTINCT FROM actor OR m.mfa_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=(auth.jwt()->>'session_id')::uuid AND x.user_id=actor AND x.created_at>=clock_timestamp()-interval '15 minutes'))
 THEN RAISE EXCEPTION 'Acceso denegado' USING ERRCODE='42501'; END IF;
 IF op IN ('admin_read','clinical_read') THEN
  IF (op='admin_read') IS DISTINCT FROM administrator OR confirmation IS NOT NULL OR evidence IS NOT NULL THEN RAISE EXCEPTION 'Acceso denegado' USING ERRCODE='42501'; END IF;
 ELSIF op='lock' AND administrator THEN
  IF confirmation IS DISTINCT FROM 'TIRCE-BLOQUEAR' OR evidence IS NOT NULL THEN RAISE EXCEPTION 'Confirmación requerida' USING ERRCODE='22023'; END IF;
  UPDATE salud_real_private.centres SET locked=true WHERE centre_id=t;
  UPDATE salud_real_private.staff SET active=false WHERE centre_id=t AND active;
  INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(t,actor,'lock');
 ELSE
  IF NOT cfg.locked OR m.user_id IS NULL OR m.active OR m.mfa_validated_at IS NULL OR
   (SELECT count(*) FROM salud_real_private.staff h WHERE h.centre_id=t)<>1 OR
   NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=m.user_id AND u.email_confirmed_at IS NOT NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())) OR
   NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=m.user_id AND f.factor_type::text='totp' AND f.status::text='verified') OR
   EXISTS(SELECT 1 FROM public.store_users h WHERE h.user_id=m.user_id AND h.is_active) OR EXISTS(SELECT 1 FROM salud_private.members h WHERE h.user_id=m.user_id) OR
   NOT EXISTS(SELECT 1 FROM public.professionals f WHERE f.id=prof AND f.tenant_id=t AND f.is_active) OR
   NOT EXISTS(SELECT 1 FROM public.stores s WHERE s.id=t AND s.slug='tirce' AND s.store_type::text='salud' AND s.status::text='activo') OR
   maxinego_internal.salud_agenda_state(t)<>'enabled_active'
  THEN RAISE EXCEPTION 'Apertura no elegible' USING ERRCODE='42501'; END IF;
  IF op='clinical_review' AND NOT administrator AND actor=m.user_id AND confirmation='TIRCE-SALUD-PRIV-1' AND evidence IS NULL THEN
   UPDATE salud_real_private.centres SET clinical_reviewed_at=clock_timestamp(),clinical_reviewed_by=actor,privacy_version='TIRCE-SALUD-PRIV-1' WHERE centre_id=t;
   INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(t,actor,'clinical_review');
  ELSIF op='recovery_review' AND administrator AND confirmation='TIRCE-RECUPERACION-VERIFICADA' AND evidence ~ '^[0-9a-f]{64}$' THEN
   UPDATE salud_real_private.centres SET recovery_reviewed_at=clock_timestamp(),recovery_reviewed_by=actor,recovery_evidence_sha256=evidence WHERE centre_id=t;
   INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(t,actor,'recovery_review');
  ELSIF op='open' AND administrator AND confirmation='TIRCE-APERTURA-EXCLUSIVA' AND evidence IS NULL THEN
   IF cfg.clinical_reviewed_by IS DISTINCT FROM m.user_id OR cfg.clinical_reviewed_at IS NULL OR cfg.privacy_version IS DISTINCT FROM 'TIRCE-SALUD-PRIV-1' OR
    cfg.recovery_reviewed_at IS NULL OR cfg.recovery_reviewed_by IS NULL OR cfg.recovery_evidence_sha256 IS NULL OR cfg.recovery_reviewed_at<clock_timestamp()-interval '7 days'
   THEN RAISE EXCEPTION 'Revisiones pendientes' USING ERRCODE='42501'; END IF;
   UPDATE salud_real_private.staff SET active=true WHERE centre_id=t AND user_id=m.user_id AND NOT active;
   IF NOT FOUND THEN RAISE EXCEPTION 'Cuenta no elegible' USING ERRCODE='42501'; END IF;
   UPDATE salud_real_private.centres SET locked=false WHERE centre_id=t;
   INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(t,actor,'open');
  ELSE RAISE EXCEPTION 'Operación no autorizada' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT * INTO cfg FROM salud_real_private.centres WHERE centre_id=t;
 RETURN jsonb_build_object('locked',cfg.locked,'clinical_reviewed',cfg.clinical_reviewed_at IS NOT NULL,'recovery_reviewed',cfg.recovery_reviewed_at IS NOT NULL AND cfg.recovery_reviewed_at>=clock_timestamp()-interval '7 days','privacy_reviewed',coalesce(cfg.privacy_version='TIRCE-SALUD-PRIV-1',false));
END $$;
REVOKE ALL ON FUNCTION salud_real_private.tirce_clinical_release(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION salud_real_private.tirce_clinical_release(uuid,text,text,text) TO authenticated;
CREATE FUNCTION public.tirce_clinical_release(p_centre uuid,p_action text,p_confirmation text DEFAULT NULL,p_evidence text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT salud_real_private.tirce_clinical_release(p_centre,p_action,p_confirmation,p_evidence)$$;
REVOKE ALL ON FUNCTION public.tirce_clinical_release(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tirce_clinical_release(uuid,text,text,text) TO authenticated;
-- Keep the existing general control operation's truthful status after exclusive opening.
CREATE OR REPLACE FUNCTION salud_real_private.control(c uuid,op text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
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
  IF FOUND THEN
   IF c='9e371582-a1a4-4bcf-bc8a-f389906c51a8' THEN UPDATE salud_real_private.staff SET active=false WHERE centre_id=c AND active; END IF;
   INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(c,actor,'lock');
  END IF;
 ELSIF op IS DISTINCT FROM 'read' THEN RAISE EXCEPTION 'Operación de clínica no autorizada' USING ERRCODE='42501';
 END IF;
 SELECT * INTO cfg FROM salud_real_private.centres WHERE centre_id=c;
 RETURN jsonb_build_object('prepared',cfg.centre_id IS NOT NULL,'locked',coalesce(cfg.locked,true),'clinical_reviewed',cfg.clinical_reviewed_at IS NOT NULL,'recovery_reviewed',cfg.recovery_reviewed_at IS NOT NULL,'privacy_reviewed',cfg.privacy_version IS NOT NULL);
END $$;

-- Require fresh credentials after opening (or re-opening) and a currently verified TOTP.
-- The original record operations and RLS stay intact, and cannot be called around this guard.
ALTER FUNCTION salud_real_private.records(uuid,uuid,text,jsonb) RENAME TO records_before_release;
REVOKE ALL ON FUNCTION salud_real_private.records_before_release(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION salud_real_private.records(c uuid,p uuid,op text,input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; opened timestamptz; session_created timestamptz; cfg salud_real_private.centres%rowtype;
BEGIN
 IF c='9e371582-a1a4-4bcf-bc8a-f389906c51a8' THEN
  actor:=salud_real_private.strong_actor();
  IF actor IS NULL THEN RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
  SELECT * INTO cfg FROM salud_real_private.centres g WHERE g.centre_id=c FOR SHARE;
  IF NOT FOUND OR cfg.locked OR NOT EXISTS(SELECT 1 FROM salud_real_private.staff m WHERE m.centre_id=c AND m.user_id=actor AND m.active AND m.mfa_validated_at IS NOT NULL AND m.user_id=cfg.clinical_reviewed_by)
   OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=actor AND f.factor_type::text='totp' AND f.status::text='verified')
   THEN RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
  SELECT max(a.happened_at) INTO opened FROM salud_real_private.control_audit a WHERE a.centre_id=c AND a.operation='open';
  SELECT s.created_at INTO session_created FROM auth.sessions s WHERE s.id=(auth.jwt()->>'session_id')::uuid AND s.user_id=actor;
  IF opened IS NULL OR session_created IS NULL OR session_created<opened THEN RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
 END IF;
 RETURN salud_real_private.records_before_release(c,p,op,input);
END $$;
REVOKE ALL ON FUNCTION salud_real_private.records(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION salud_real_private.records(uuid,uuid,text,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.salud_clinical_records(p_centre uuid,p_patient uuid,p_operation text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT salud_real_private.records(p_centre,p_patient,p_operation,p_input) $$;
REVOKE ALL ON FUNCTION public.salud_clinical_records(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.salud_clinical_records(uuid,uuid,text,jsonb) TO authenticated;
