-- CRM 6D: independent pause/resume of the existing Laboratory pilot, never real sending.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.crm_pilot_control (
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE
 CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 enabled boolean NOT NULL,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 changed_by uuid
);
ALTER TABLE maxinego_internal.crm_pilot_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.crm_pilot_control FROM PUBLIC,anon,authenticated,service_role;
-- Preserve the current operational status; no commerce is newly enabled.
INSERT INTO maxinego_internal.crm_pilot_control(tenant_id,enabled)
 SELECT id,true FROM public.stores WHERE id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid;
CREATE TABLE maxinego_internal.crm_pilot_control_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.crm_pilot_control(tenant_id) ON DELETE CASCADE,
 enabled boolean NOT NULL,
 changed_by uuid NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX crm_pilot_control_events_recent ON maxinego_internal.crm_pilot_control_events(tenant_id,changed_at DESC,id);
ALTER TABLE maxinego_internal.crm_pilot_control_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.crm_pilot_control_events FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.crm_pilot_available(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce(p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND auth.uid() IS NOT NULL
 AND maxinego_internal.is_tenant_admin(p_tenant)
 AND maxinego_internal.module_enabled(p_tenant,'clientes')
 AND EXISTS(SELECT 1 FROM maxinego_internal.crm_pilot_control c WHERE c.tenant_id=p_tenant AND c.enabled),false);
$fn$;
CREATE FUNCTION public.crm_pilot_available(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.crm_pilot_available(p_tenant);
$fn$;
REVOKE ALL ON FUNCTION public.crm_pilot_available(uuid),maxinego_internal.crm_pilot_available(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.crm_pilot_available(uuid),maxinego_internal.crm_pilot_available(uuid) TO authenticated;

-- Restrictive policies supplement, not replace, existing tenant and permission checks.
CREATE POLICY crm_6d_consent_gate ON public.crm_marketing_consent_pilot AS RESTRICTIVE FOR ALL TO authenticated
 USING(maxinego_internal.crm_pilot_available(tenant_id)) WITH CHECK(maxinego_internal.crm_pilot_available(tenant_id));
CREATE POLICY crm_6d_draft_gate ON public.crm_campaign_drafts_pilot AS RESTRICTIVE FOR ALL TO authenticated
 USING(maxinego_internal.crm_pilot_available(tenant_id)) WITH CHECK(maxinego_internal.crm_pilot_available(tenant_id));
CREATE POLICY crm_6d_simulation_gate ON public.crm_campaign_simulations_pilot AS RESTRICTIVE FOR ALL TO authenticated
 USING(maxinego_internal.crm_pilot_available(tenant_id)) WITH CHECK(maxinego_internal.crm_pilot_available(tenant_id));

-- Lock writes against pauses so no new write can complete after the pause commits.
CREATE FUNCTION maxinego_internal.crm_pilot_require_locked(p_tenant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE v_enabled boolean;
BEGIN
 IF p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR auth.uid() IS NULL
 OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE OR maxinego_internal.module_enabled(p_tenant,'clientes') IS NOT TRUE THEN
  RAISE EXCEPTION 'CRM no autorizado' USING ERRCODE='42501';
 END IF;
 SELECT enabled INTO v_enabled FROM maxinego_internal.crm_pilot_control WHERE tenant_id=p_tenant FOR SHARE;
 IF v_enabled IS NOT TRUE THEN RAISE EXCEPTION 'CRM pausado' USING ERRCODE='42501'; END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.crm_pilot_require_locked(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION maxinego_internal.crm_pilot_gate_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM maxinego_internal.crm_pilot_require_locked(NEW.tenant_id);
 RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.crm_pilot_gate_write() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER crm_6d_gate_write BEFORE INSERT ON public.crm_marketing_consent_pilot FOR EACH ROW EXECUTE FUNCTION maxinego_internal.crm_pilot_gate_write();
CREATE TRIGGER crm_6d_gate_write BEFORE INSERT OR UPDATE ON public.crm_campaign_drafts_pilot FOR EACH ROW EXECUTE FUNCTION maxinego_internal.crm_pilot_gate_write();
CREATE TRIGGER crm_6d_gate_write BEFORE INSERT ON public.crm_campaign_simulations_pilot FOR EACH ROW EXECUTE FUNCTION maxinego_internal.crm_pilot_gate_write();

-- SuperAdmin can see aggregate facts even when the pilot is paused. No contact data.
CREATE FUNCTION maxinego_internal.crm_pilot_admin(p_enabled boolean DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); t CONSTANT uuid:='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'; c maxinego_internal.crm_pilot_control%ROWTYPE;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Solo SuperAdmin' USING ERRCODE='42501'; END IF;
 IF p_enabled IS NULL THEN
  SELECT * INTO c FROM maxinego_internal.crm_pilot_control WHERE tenant_id=t;
 ELSE
  SELECT * INTO c FROM maxinego_internal.crm_pilot_control WHERE tenant_id=t FOR UPDATE;
  IF c.tenant_id IS NULL OR p_expected IS DISTINCT FROM c.revision THEN RAISE EXCEPTION 'El estado cambió; actualizá' USING ERRCODE='40001'; END IF;
  IF c.enabled IS DISTINCT FROM p_enabled THEN
   UPDATE maxinego_internal.crm_pilot_control SET enabled=p_enabled,revision=gen_random_uuid(),changed_at=clock_timestamp(),changed_by=actor WHERE tenant_id=t RETURNING * INTO c;
   INSERT INTO maxinego_internal.crm_pilot_control_events(tenant_id,enabled,changed_by,changed_at) VALUES(t,c.enabled,actor,c.changed_at);
  END IF;
 END IF;
 IF c.tenant_id IS NULL THEN RAISE EXCEPTION 'Laboratorio no disponible' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('tenant_id',t,'enabled',c.enabled,'revision',c.revision,'changed_at',c.changed_at,'real_sending_enabled',false,
  'consent_events',(SELECT count(*) FROM public.crm_marketing_consent_pilot WHERE tenant_id=t),
  'drafts',(SELECT count(*) FROM public.crm_campaign_drafts_pilot WHERE tenant_id=t),
  'simulations',(SELECT count(*) FROM public.crm_campaign_simulations_pilot WHERE tenant_id=t),
  'selections',(SELECT coalesce(sum(selected_count),0) FROM public.crm_campaign_simulations_pilot WHERE tenant_id=t),
  'real_messages',(SELECT coalesce(sum(real_messages),0) FROM public.crm_campaign_simulations_pilot WHERE tenant_id=t),
  'events',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.changed_at DESC,x.id) FROM
    (SELECT id,enabled,changed_at FROM maxinego_internal.crm_pilot_control_events WHERE tenant_id=t ORDER BY changed_at DESC,id LIMIT 20) x),'[]'::jsonb));
END
$fn$;
CREATE FUNCTION public.crm_pilot_admin(p_enabled boolean DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.crm_pilot_admin(p_enabled,p_expected);
$fn$;
REVOKE ALL ON FUNCTION public.crm_pilot_admin(boolean,uuid),maxinego_internal.crm_pilot_admin(boolean,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.crm_pilot_admin(boolean,uuid),maxinego_internal.crm_pilot_admin(boolean,uuid) TO authenticated;

-- Also gate idempotent existing simulation requests before any result is read.
CREATE OR REPLACE FUNCTION maxinego_internal.crm_campaign_simulate_pilot(p_tenant uuid,p_campaign uuid,p_revision uuid,p_positions bigint[],p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); draft public.crm_campaign_drafts_pilot%ROWTYPE;
 existing public.crm_campaign_simulations_pilot%ROWTYPE; n integer; checked integer;
BEGIN
 PERFORM maxinego_internal.crm_pilot_require_locked(p_tenant);
 IF p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR actor IS NULL
 OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE OR maxinego_internal.module_enabled(p_tenant,'clientes') IS NOT TRUE THEN
  RAISE EXCEPTION 'Campaña no autorizada' USING ERRCODE='42501';
 END IF;
 IF p_request IS NULL OR p_campaign IS NULL OR p_revision IS NULL OR p_positions IS NULL
 OR cardinality(p_positions) NOT BETWEEN 1 AND 5000 OR array_ndims(p_positions)<>1 OR array_position(p_positions,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Selección de simulación inválida' USING ERRCODE='22023';
 END IF;
 n:=cardinality(p_positions);
 IF (SELECT count(DISTINCT p) FROM unnest(p_positions) p)<>n THEN RAISE EXCEPTION 'Selección duplicada' USING ERRCODE='22023'; END IF;
 SELECT * INTO draft FROM public.crm_campaign_drafts_pilot WHERE tenant_id=p_tenant AND id=p_campaign FOR UPDATE;
 IF NOT FOUND OR draft.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Borrador modificado; actualice' USING ERRCODE='40001'; END IF;
 SELECT * INTO existing FROM public.crm_campaign_simulations_pilot WHERE id=p_request;
 IF FOUND THEN
  IF existing.tenant_id IS DISTINCT FROM p_tenant OR existing.campaign_id IS DISTINCT FROM p_campaign
  OR existing.campaign_revision IS DISTINCT FROM p_revision OR existing.recorded_by IS DISTINCT FROM actor OR existing.selected_count IS DISTINCT FROM n THEN
   RAISE EXCEPTION 'Solicitud de simulación no autorizada' USING ERRCODE='42501';
  END IF;
  RETURN jsonb_build_object('id',existing.id,'selected_count',existing.selected_count,'real_messages',0,'evidence',existing.evidence);
 END IF;
 -- El bloqueo es el mismo que usa el evento 6A; orden estable evita interbloqueos.
 PERFORM 1 FROM public.merchant_customer_profiles cp
 WHERE cp.tenant_id=p_tenant AND cp.id IN (SELECT ce.profile_id FROM public.crm_marketing_consent_pilot ce WHERE ce.tenant_id=p_tenant AND ce.position=ANY(p_positions))
 ORDER BY cp.id FOR UPDATE;
 SELECT count(*) INTO checked FROM public.crm_marketing_consent_pilot ce
 WHERE ce.tenant_id=p_tenant AND ce.position=ANY(p_positions)
 AND ce.evidence='pilot_simulation_v1' AND ce.channel='whatsapp' AND ce.purpose='marketing' AND ce.decision='granted'
 AND NOT EXISTS(SELECT 1 FROM public.crm_marketing_consent_pilot newer WHERE newer.tenant_id=ce.tenant_id AND newer.profile_id=ce.profile_id AND newer.position>ce.position);
 IF checked<>n THEN RAISE EXCEPTION 'La audiencia cambió; actualice antes de simular' USING ERRCODE='40001'; END IF;
 INSERT INTO public.crm_campaign_simulations_pilot(id,tenant_id,campaign_id,campaign_revision,selected_count,recorded_by)
 VALUES(p_request,p_tenant,p_campaign,p_revision,n,actor);
 RETURN jsonb_build_object('id',p_request,'selected_count',n,'real_messages',0,'evidence','pilot_simulation_v1');
END
$fn$;
