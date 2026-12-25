-- CRM 6A: historial de decisiones SIMULADAS de marketing para el Laboratorio.
-- No se copian contactos, no se infiere consentimiento ni se envían mensajes.
SET LOCAL lock_timeout = '3s';
CREATE TABLE public.crm_marketing_consent_pilot (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 position bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 prior_position bigint CHECK (prior_position IS NULL OR prior_position > 0),
 tenant_id uuid NOT NULL CHECK (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 profile_id uuid NOT NULL,
 contact_hash text NOT NULL CHECK (contact_hash ~ '^[0-9a-f]{64}$'),
 channel text NOT NULL DEFAULT 'whatsapp' CHECK (channel = 'whatsapp'),
 purpose text NOT NULL DEFAULT 'marketing' CHECK (purpose = 'marketing'),
 evidence text NOT NULL DEFAULT 'pilot_simulation_v1' CHECK (evidence = 'pilot_simulation_v1'),
 decision text NOT NULL CHECK (decision IN ('granted','revoked')),
 recorded_by uuid NOT NULL DEFAULT auth.uid(),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY (tenant_id,profile_id) REFERENCES public.merchant_customer_profiles(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX crm_marketing_consent_pilot_latest ON public.crm_marketing_consent_pilot(tenant_id,profile_id,position DESC);
ALTER TABLE public.crm_marketing_consent_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_marketing_consent_pilot FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.crm_marketing_consent_pilot TO authenticated;
GRANT INSERT (tenant_id,profile_id,contact_hash,decision,prior_position) ON public.crm_marketing_consent_pilot TO authenticated;
CREATE POLICY crm_marketing_pilot_read ON public.crm_marketing_consent_pilot FOR SELECT TO authenticated
 USING (tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
 AND maxinego_internal.is_tenant_admin(tenant_id)
 AND maxinego_internal.module_enabled(tenant_id,'clientes'));
CREATE POLICY crm_marketing_pilot_insert ON public.crm_marketing_consent_pilot FOR INSERT TO authenticated
 WITH CHECK (tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
 AND maxinego_internal.is_tenant_admin(tenant_id)
 AND maxinego_internal.module_enabled(tenant_id,'clientes')
 AND auth.uid() IS NOT NULL AND recorded_by=auth.uid()
 AND evidence='pilot_simulation_v1' AND channel='whatsapp' AND purpose='marketing');
COMMENT ON TABLE public.crm_marketing_consent_pilot IS 'Exclusivo Laboratorio: registro append-only de decisiones ficticias. No es consentimiento comercial real ni autoriza envíos.';

-- Serializa por ficha; una decisión anterior no puede sobreescribir una baja reciente.
CREATE FUNCTION maxinego_internal.crm_marketing_pilot_check_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE latest bigint;
BEGIN
 IF NEW.tenant_id IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
 OR auth.uid() IS NULL OR maxinego_internal.is_tenant_admin(NEW.tenant_id) IS NOT TRUE
 OR maxinego_internal.module_enabled(NEW.tenant_id,'clientes') IS NOT TRUE THEN
  RAISE EXCEPTION 'CRM no autorizado' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.merchant_customer_profiles WHERE tenant_id=NEW.tenant_id AND id=NEW.profile_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ficha no autorizada' USING ERRCODE='42501'; END IF;
 SELECT position INTO latest FROM public.crm_marketing_consent_pilot
 WHERE tenant_id=NEW.tenant_id AND profile_id=NEW.profile_id ORDER BY position DESC LIMIT 1;
 IF NEW.prior_position IS DISTINCT FROM latest THEN
  RAISE EXCEPTION 'La decisión cambió; actualice la ficha' USING ERRCODE='40001';
 END IF;
 RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.crm_marketing_pilot_check_revision() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER crm_marketing_pilot_check_revision BEFORE INSERT ON public.crm_marketing_consent_pilot
 FOR EACH ROW EXECUTE FUNCTION maxinego_internal.crm_marketing_pilot_check_revision();
