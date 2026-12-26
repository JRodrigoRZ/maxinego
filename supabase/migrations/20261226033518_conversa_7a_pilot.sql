-- Conversa 7A: laboratory-only channel simulation and immutable example library.
-- No credentials, contacts, provider integration, live consent, or send function.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.conversa_7a_state (
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE
 CHECK (tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 simulated_connected boolean NOT NULL DEFAULT false,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 changed_by uuid,
 mode text NOT NULL DEFAULT 'simulation' CHECK(mode='simulation'),
 real_sending_enabled boolean NOT NULL DEFAULT false CHECK(real_sending_enabled=false)
);
CREATE TABLE maxinego_internal.conversa_7a_templates (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.conversa_7a_state(tenant_id) ON DELETE CASCADE,
 template_key text NOT NULL CHECK(template_key ~ '^[a-z][a-z0-9_]{1,59}$'),
 category text NOT NULL CHECK(category IN ('MARKETING','UTILITY','AUTHENTICATION')),
 simulated_status text NOT NULL CHECK(simulated_status IN ('approved_demo','pending_demo','rejected_demo','paused_demo')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 1024),
 examples jsonb NOT NULL CHECK(jsonb_typeof(examples)='object'),
 PRIMARY KEY(tenant_id,template_key)
);
CREATE TABLE maxinego_internal.conversa_7a_test_recipients (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.conversa_7a_state(tenant_id) ON DELETE CASCADE,
 test_key text NOT NULL CHECK(test_key IN ('demo_a','demo_b','demo_c')),
 marketing_permission text NOT NULL CHECK(marketing_permission IN ('granted_demo','absent_demo','revoked_demo')),
 PRIMARY KEY(tenant_id,test_key)
);
ALTER TABLE maxinego_internal.conversa_7a_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.conversa_7a_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.conversa_7a_test_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.conversa_7a_state,maxinego_internal.conversa_7a_templates,maxinego_internal.conversa_7a_test_recipients FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO maxinego_internal.conversa_7a_state(tenant_id)
 SELECT id FROM public.stores WHERE id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
-- All content is synthetic; Meta has not reviewed it. Categories follow Meta's illustrative guidance.
INSERT INTO maxinego_internal.conversa_7a_templates(tenant_id,template_key,category,simulated_status,body,examples)
 SELECT s.tenant_id,t.template_key,t.category,t.simulated_status,t.body,t.examples
 FROM maxinego_internal.conversa_7a_state s CROSS JOIN (VALUES
 ('recuperacion_cliente','MARKETING','approved_demo','Hola, {{nombre}}. Te esperamos en nuestro comercio. Respondé BAJA si no querés recibir promociones.','{"nombre":"Cliente de prueba"}'::jsonb),
 ('pedido_listo','UTILITY','approved_demo','Hola, {{nombre}}. Tu pedido {{referencia}} ya está listo para retirar.','{"nombre":"Cliente de prueba","referencia":"DEMO-001"}'::jsonb),
 ('cita_confirmada','UTILITY','pending_demo','Hola, {{nombre}}. Tu cita solicitada está confirmada para el {{fecha}} a las {{hora}}.','{"nombre":"Cliente de prueba","fecha":"10/01/2027","hora":"10:30"}'::jsonb),
 ('nueva_promocion','MARKETING','pending_demo','Hola, {{nombre}}. Consultá nuestras novedades. Respondé BAJA si no querés recibir promociones.','{"nombre":"Cliente de prueba"}'::jsonb),
 ('codigo_verificacion','AUTHENTICATION','pending_demo','{{codigo}} es tu código de verificación. No lo compartas.','{"codigo":"000000"}'::jsonb)
 ) AS t(template_key,category,simulated_status,body,examples);
INSERT INTO maxinego_internal.conversa_7a_test_recipients(tenant_id,test_key,marketing_permission)
 SELECT s.tenant_id,t.test_key,t.permission FROM maxinego_internal.conversa_7a_state s CROSS JOIN (VALUES
 ('demo_a','granted_demo'),('demo_b','absent_demo'),('demo_c','revoked_demo')) t(test_key,permission);
CREATE FUNCTION maxinego_internal.conversa_7a_available(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce(p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND auth.uid() IS NOT NULL
 AND maxinego_internal.is_tenant_admin(p_tenant) IS TRUE
 AND EXISTS(SELECT 1 FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant AND mode='simulation' AND NOT real_sending_enabled),false);
$fn$;
CREATE FUNCTION public.conversa_7a_available(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.conversa_7a_available(p_tenant);
$fn$;
REVOKE ALL ON FUNCTION public.conversa_7a_available(uuid),maxinego_internal.conversa_7a_available(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.conversa_7a_available(uuid),maxinego_internal.conversa_7a_available(uuid) TO authenticated;
CREATE FUNCTION maxinego_internal.conversa_7a_snapshot(p_tenant uuid,p_connected boolean DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); c maxinego_internal.conversa_7a_state%ROWTYPE; crm boolean; draft_count bigint; sim_count bigint;
BEGIN
 IF maxinego_internal.conversa_7a_available(p_tenant) IS NOT TRUE OR actor IS NULL THEN RAISE EXCEPTION 'Conversa no autorizado' USING ERRCODE='42501'; END IF;
 IF p_connected IS NULL THEN
  IF p_expected IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant;
 ELSE
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR UPDATE;
  IF NOT FOUND OR p_expected IS DISTINCT FROM c.revision THEN RAISE EXCEPTION 'Estado modificado; actualizá' USING ERRCODE='40001'; END IF;
  IF c.simulated_connected IS DISTINCT FROM p_connected THEN
   UPDATE maxinego_internal.conversa_7a_state SET simulated_connected=p_connected,revision=gen_random_uuid(),changed_at=clock_timestamp(),changed_by=actor WHERE tenant_id=p_tenant RETURNING * INTO c;
  END IF;
 END IF;
 IF c.tenant_id IS NULL THEN RAISE EXCEPTION 'Laboratorio no disponible' USING ERRCODE='42501'; END IF;
 -- Integration contract only: counts from existing authorized CRM; no contact records copied.
 crm:=maxinego_internal.crm_pilot_available(p_tenant) IS TRUE;
 IF crm THEN
  PERFORM maxinego_internal.crm_pilot_require_locked(p_tenant);
  SELECT count(*) INTO draft_count FROM public.crm_campaign_drafts_pilot WHERE tenant_id=p_tenant;
  SELECT count(*) INTO sim_count FROM public.crm_campaign_simulations_pilot WHERE tenant_id=p_tenant;
 END IF;
 RETURN jsonb_build_object('tenant_id',c.tenant_id,'mode',c.mode,'simulated_connected',c.simulated_connected,'revision',c.revision,'changed_at',c.changed_at,'real_sending_enabled',false,'real_messages',0,'provider_connected',false,
 'templates',coalesce((SELECT jsonb_agg(jsonb_build_object('key',template_key,'category',category,'status',simulated_status,'body',body,'examples',examples,'meta_approved',false) ORDER BY template_key) FROM maxinego_internal.conversa_7a_templates WHERE tenant_id=p_tenant),'[]'::jsonb),
 'recipients',coalesce((SELECT jsonb_agg(jsonb_build_object('key',test_key,'marketing_permission',marketing_permission,'real_consent',false) ORDER BY test_key) FROM maxinego_internal.conversa_7a_test_recipients WHERE tenant_id=p_tenant),'[]'::jsonb),
 'crm_available',crm,'crm_drafts',draft_count,'crm_simulations',sim_count);
END
$fn$;
CREATE FUNCTION public.conversa_7a_snapshot(p_tenant uuid,p_connected boolean DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.conversa_7a_snapshot(p_tenant,p_connected,p_expected);
$fn$;
REVOKE ALL ON FUNCTION public.conversa_7a_snapshot(uuid,boolean,uuid),maxinego_internal.conversa_7a_snapshot(uuid,boolean,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.conversa_7a_snapshot(uuid,boolean,uuid),maxinego_internal.conversa_7a_snapshot(uuid,boolean,uuid) TO authenticated;
