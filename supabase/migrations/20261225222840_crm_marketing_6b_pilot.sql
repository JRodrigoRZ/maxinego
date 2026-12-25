-- CRM 6B: borradores de campañas y resultados de simulación, exclusivamente Laboratorio.
SET LOCAL lock_timeout='3s';
CREATE TABLE public.crm_campaign_drafts_pilot (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid) REFERENCES public.stores(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(char_length(btrim(name)) BETWEEN 2 AND 80),
 template text NOT NULL CHECK(char_length(btrim(template)) BETWEEN 1 AND 500),
 segment text NOT NULL CHECK(segment IN ('all','new','repeated','vip','winback','eligible')),
 channel text NOT NULL DEFAULT 'whatsapp' CHECK(channel='whatsapp'),
 evidence text NOT NULL DEFAULT 'pilot_simulation_v1' CHECK(evidence='pilot_simulation_v1'),
 created_by uuid NOT NULL DEFAULT auth.uid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 UNIQUE(tenant_id,id)
);
CREATE INDEX crm_campaign_drafts_pilot_recent ON public.crm_campaign_drafts_pilot(tenant_id,updated_at DESC,id);
ALTER TABLE public.crm_campaign_drafts_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_campaign_drafts_pilot FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.crm_campaign_drafts_pilot TO authenticated;
GRANT INSERT(tenant_id,name,template,segment) ON public.crm_campaign_drafts_pilot TO authenticated;
GRANT UPDATE(name,template,segment) ON public.crm_campaign_drafts_pilot TO authenticated;
CREATE POLICY crm_campaign_pilot_select ON public.crm_campaign_drafts_pilot FOR SELECT TO authenticated
 USING(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));
CREATE POLICY crm_campaign_pilot_insert ON public.crm_campaign_drafts_pilot FOR INSERT TO authenticated
 WITH CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes') AND created_by=auth.uid());
CREATE POLICY crm_campaign_pilot_update ON public.crm_campaign_drafts_pilot FOR UPDATE TO authenticated
 USING(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'))
 WITH CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));

CREATE FUNCTION maxinego_internal.crm_campaign_pilot_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN NEW.revision:=gen_random_uuid(); NEW.updated_at:=clock_timestamp(); RETURN NEW; END
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.crm_campaign_pilot_revision() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER crm_campaign_pilot_revision BEFORE UPDATE ON public.crm_campaign_drafts_pilot
 FOR EACH ROW EXECUTE FUNCTION maxinego_internal.crm_campaign_pilot_revision();

CREATE TABLE public.crm_campaign_simulations_pilot (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 campaign_id uuid NOT NULL,
 campaign_revision uuid NOT NULL,
 selected_count integer NOT NULL CHECK(selected_count BETWEEN 1 AND 5000),
 real_messages integer NOT NULL DEFAULT 0 CHECK(real_messages=0),
 evidence text NOT NULL DEFAULT 'pilot_simulation_v1' CHECK(evidence='pilot_simulation_v1'),
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(tenant_id,campaign_id) REFERENCES public.crm_campaign_drafts_pilot(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX crm_campaign_simulations_pilot_recent ON public.crm_campaign_simulations_pilot(tenant_id,campaign_id,recorded_at DESC);
ALTER TABLE public.crm_campaign_simulations_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_campaign_simulations_pilot FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.crm_campaign_simulations_pilot TO authenticated;
CREATE POLICY crm_campaign_sim_pilot_select ON public.crm_campaign_simulations_pilot FOR SELECT TO authenticated
 USING(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));

-- Verifica de nuevo cada permiso ficticio vigente y registra solo un conteo.
-- No realiza solicitudes HTTP, no envía mensajes ni almacena destinatarios.
CREATE FUNCTION maxinego_internal.crm_campaign_simulate_pilot(p_tenant uuid,p_campaign uuid,p_revision uuid,p_positions bigint[],p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); draft public.crm_campaign_drafts_pilot%ROWTYPE;
 existing public.crm_campaign_simulations_pilot%ROWTYPE; n integer; checked integer;
BEGIN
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
CREATE FUNCTION public.crm_campaign_simulate_pilot(p_tenant uuid,p_campaign uuid,p_revision uuid,p_positions bigint[],p_request uuid)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.crm_campaign_simulate_pilot(p_tenant,p_campaign,p_revision,p_positions,p_request) $$;
REVOKE ALL ON FUNCTION public.crm_campaign_simulate_pilot(uuid,uuid,uuid,bigint[],uuid),maxinego_internal.crm_campaign_simulate_pilot(uuid,uuid,uuid,bigint[],uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.crm_campaign_simulate_pilot(uuid,uuid,uuid,bigint[],uuid),maxinego_internal.crm_campaign_simulate_pilot(uuid,uuid,uuid,bigint[],uuid) TO authenticated;
COMMENT ON TABLE public.crm_campaign_simulations_pilot IS 'Cantidad validada de permisos ficticios seleccionados; no son entregas ni conversiones ni autorizan envíos.';
