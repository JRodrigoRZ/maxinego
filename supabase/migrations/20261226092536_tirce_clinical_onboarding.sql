-- Prepare one authorized professional's MFA without enabling the clinical data plane.
SET LOCAL lock_timeout='4s';
ALTER TABLE salud_real_private.staff ADD COLUMN assigned_by uuid REFERENCES auth.users(id);
ALTER TABLE salud_real_private.staff ADD COLUMN mfa_validated_at timestamptz;
ALTER TABLE salud_real_private.control_audit DROP CONSTRAINT control_audit_operation_check;
ALTER TABLE salud_real_private.control_audit ADD CONSTRAINT control_audit_operation_check
 CHECK(operation IN ('prepare','lock','assign_staff','staff_mfa_verified'));
CREATE FUNCTION salud_real_private.tirce_clinical_onboarding(c uuid,op text,email_address text,confirmation text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='4s' AS $$
DECLARE actor uuid:=auth.uid(); strong uuid; target uuid; sid uuid; cfg salud_real_private.centres%rowtype; member salud_real_private.staff%rowtype;
 t constant uuid:='9e371582-a1a4-4bcf-bc8a-f389906c51a8'; prof constant uuid:='1f301142-0ca8-4f3b-84b0-832f52c01259';
BEGIN
 IF actor IS NULL OR c IS DISTINCT FROM t THEN RAISE EXCEPTION 'Acceso denegado' USING ERRCODE='42501'; END IF;
 IF op IN ('admin_read','assign') THEN
  strong:=salud_real_private.strong_actor();
  IF strong IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Acceso denegado' USING ERRCODE='42501'; END IF;
  SELECT * INTO cfg FROM salud_real_private.centres g WHERE g.centre_id=t FOR UPDATE;
  IF NOT FOUND OR NOT cfg.locked OR NOT cfg.solo_practice OR maxinego_internal.salud_agenda_state(t)<>'enabled_active' OR
     NOT EXISTS(SELECT 1 FROM public.stores s WHERE s.id=t AND s.slug='tirce' AND s.store_type::text='salud' AND s.status::text='activo')
  THEN RAISE EXCEPTION 'Centro no elegible' USING ERRCODE='42501'; END IF;
  IF op='assign' THEN
   IF confirmation IS DISTINCT FROM 'TIRCE-CUENTA-INDIVIDUAL-1' OR length(btrim(coalesce(email_address,''))) NOT BETWEEN 5 AND 254
   THEN RAISE EXCEPTION 'Confirmación individual requerida' USING ERRCODE='42501'; END IF;
   SELECT u.id INTO target FROM auth.users u WHERE lower(u.email)=lower(btrim(email_address)) AND u.email_confirmed_at IS NOT NULL AND NOT u.is_anonymous
     AND (u.banned_until IS NULL OR u.banned_until<=now()) FOR UPDATE;
   IF target IS NULL OR target=actor OR EXISTS(SELECT 1 FROM public.store_users m WHERE m.user_id=target AND m.is_active)
     OR EXISTS(SELECT 1 FROM salud_private.members m WHERE m.user_id=target)
     OR EXISTS(SELECT 1 FROM public.orders o WHERE o.customer_id=target)
     OR EXISTS(SELECT 1 FROM public.appointments a WHERE a.customer_id=target)
     OR NOT EXISTS(SELECT 1 FROM public.professionals f WHERE f.id=prof AND f.tenant_id=t AND f.is_active)
     OR EXISTS(SELECT 1 FROM salud_real_private.staff m WHERE m.centre_id=t AND (m.user_id<>target OR m.role<>'professional' OR m.specialty<>'nut' OR m.professional_id IS DISTINCT FROM prof OR m.assigned_by IS NULL OR m.active))
     OR EXISTS(SELECT 1 FROM salud_real_private.staff m WHERE m.user_id=target AND m.centre_id<>t)
   THEN RAISE EXCEPTION 'Cuenta clínica no elegible' USING ERRCODE='22023'; END IF;
   INSERT INTO salud_real_private.staff(centre_id,user_id,role,specialty,professional_id,active,assigned_by)
     VALUES(t,target,'professional','nut',prof,false,actor) ON CONFLICT(centre_id,user_id) DO NOTHING;
   IF FOUND THEN INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(t,actor,'assign_staff'); END IF;
  ELSIF email_address IS NOT NULL OR confirmation IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023';
  END IF;
  SELECT * INTO member FROM salud_real_private.staff m WHERE m.centre_id=t AND m.role='professional' AND m.specialty='nut' AND m.professional_id=prof AND m.assigned_by IS NOT NULL AND NOT m.active;
  RETURN jsonb_build_object('assigned',member.user_id IS NOT NULL,'verified',member.mfa_validated_at IS NOT NULL,'locked',true);
 END IF;
 IF (op IS DISTINCT FROM 'preflight' AND op IS DISTINCT FROM 'verify') OR email_address IS NOT NULL OR confirmation IS NOT NULL
 THEN RAISE EXCEPTION 'Operación no autorizada' USING ERRCODE='42501'; END IF;
 SELECT * INTO cfg FROM salud_real_private.centres g WHERE g.centre_id=t FOR SHARE;
 IF NOT FOUND OR NOT cfg.locked OR NOT cfg.solo_practice OR maxinego_internal.salud_agenda_state(t)<>'enabled_active'
 THEN RETURN jsonb_build_object('assigned',false,'verified',false,'locked',coalesce(cfg.locked,true)); END IF;
 SELECT * INTO member FROM salud_real_private.staff m WHERE m.centre_id=t AND m.user_id=actor AND m.role='professional' AND m.specialty='nut' AND m.professional_id=prof AND m.assigned_by IS NOT NULL AND NOT m.active FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.store_users m WHERE m.user_id=actor AND m.is_active)
 OR EXISTS(SELECT 1 FROM salud_private.members m WHERE m.user_id=actor)
 OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now()))
 OR NOT EXISTS(SELECT 1 FROM public.professionals f WHERE f.id=prof AND f.tenant_id=t AND f.is_active)
 OR NOT coalesce(auth.jwt()->>'session_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
 THEN RAISE EXCEPTION 'Acceso denegado' USING ERRCODE='42501'; END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=actor AND s.created_at>=member.created_at AND (s.not_after IS NULL OR s.not_after>now()))
 THEN RAISE EXCEPTION 'Iniciá sesión nuevamente' USING ERRCODE='42501'; END IF;
 IF op='verify' THEN
  IF salud_real_private.strong_actor() IS DISTINCT FROM actor OR
   NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=actor AND f.status::text='verified' AND f.factor_type::text='totp')
  THEN RAISE EXCEPTION 'Doble factor obligatorio' USING ERRCODE='42501'; END IF;
  UPDATE salud_real_private.staff SET mfa_validated_at=clock_timestamp() WHERE centre_id=t AND user_id=actor AND NOT active AND mfa_validated_at IS NULL;
  IF FOUND THEN INSERT INTO salud_real_private.control_audit(centre_id,actor_id,operation) VALUES(t,actor,'staff_mfa_verified'); END IF;
  RETURN jsonb_build_object('assigned',true,'verified',true,'locked',true);
 END IF;
 RETURN jsonb_build_object('assigned',true,'verified',member.mfa_validated_at IS NOT NULL,'locked',true);
END $$;
REVOKE ALL ON FUNCTION salud_real_private.tirce_clinical_onboarding(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION salud_real_private.tirce_clinical_onboarding(uuid,text,text,text) TO authenticated;
CREATE FUNCTION public.tirce_clinical_onboarding(p_centre uuid,p_action text,p_email text DEFAULT NULL,p_confirmation text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT salud_real_private.tirce_clinical_onboarding(p_centre,p_action,p_email,p_confirmation)$$;
REVOKE ALL ON FUNCTION public.tirce_clinical_onboarding(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tirce_clinical_onboarding(uuid,text,text,text) TO authenticated;
