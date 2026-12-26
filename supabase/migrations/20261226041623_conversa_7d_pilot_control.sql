-- 7D: SuperAdmin control of the exclusive simulated pilot. No provider or live messages.
SET LOCAL lock_timeout='3s';
-- The connection row is also the serialization point for all 7A/7B/7C operations.
ALTER TABLE maxinego_internal.conversa_7a_state
 ADD COLUMN pilot_enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN pilot_revision uuid NOT NULL DEFAULT gen_random_uuid(),
 ADD COLUMN pilot_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ADD COLUMN pilot_changed_by uuid;
CREATE TABLE maxinego_internal.conversa_7d_control_events (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.conversa_7a_state(tenant_id) ON DELETE CASCADE,
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 enabled boolean NOT NULL,changed_at timestamptz NOT NULL,changed_by uuid NOT NULL
);
CREATE INDEX conversa_7d_recent ON maxinego_internal.conversa_7d_control_events(tenant_id,changed_at DESC,id);
CREATE INDEX conversa_7d_inbox_quota ON maxinego_internal.conversa_7c_messages(tenant_id,recorded_at DESC) WHERE actor IS NOT NULL AND kind<>'optout';
ALTER TABLE maxinego_internal.conversa_7d_control_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.conversa_7d_control_events FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION maxinego_internal.conversa_7a_available(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce(p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND auth.uid() IS NOT NULL
 AND maxinego_internal.is_tenant_admin(p_tenant) IS TRUE
 AND EXISTS(SELECT 1 FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant AND pilot_enabled AND mode='simulation' AND NOT real_sending_enabled),false);
$fn$;
CREATE OR REPLACE FUNCTION maxinego_internal.conversa_7a_snapshot(p_tenant uuid,p_connected boolean DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); c maxinego_internal.conversa_7a_state%ROWTYPE; crm boolean; draft_count bigint; sim_count bigint;
BEGIN
 IF maxinego_internal.conversa_7a_available(p_tenant) IS NOT TRUE OR actor IS NULL THEN RAISE EXCEPTION 'Conversa no autorizado' USING ERRCODE='42501'; END IF;
 IF p_connected IS NULL THEN
  IF p_expected IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR SHARE;
 ELSE
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR UPDATE;
  IF c.pilot_enabled IS NOT TRUE THEN RAISE EXCEPTION 'Conversa pausada por SuperAdmin' USING ERRCODE='42501'; END IF;
  IF c.tenant_id IS NULL OR p_expected IS DISTINCT FROM c.revision THEN RAISE EXCEPTION 'Estado modificado; actualizá' USING ERRCODE='40001'; END IF;
  IF c.simulated_connected IS DISTINCT FROM p_connected THEN
   UPDATE maxinego_internal.conversa_7a_state SET simulated_connected=p_connected,revision=gen_random_uuid(),changed_at=clock_timestamp(),changed_by=actor WHERE tenant_id=p_tenant RETURNING * INTO c;
  END IF;
 END IF;
 IF c.pilot_enabled IS NOT TRUE THEN RAISE EXCEPTION 'Conversa pausada por SuperAdmin' USING ERRCODE='42501'; END IF;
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
CREATE OR REPLACE FUNCTION maxinego_internal.conversa_7b_queue(p_tenant uuid,p_action text DEFAULT 'read',p_run uuid DEFAULT NULL,p_expected uuid DEFAULT NULL,p_template text DEFAULT NULL,p_crm_sim uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); conn maxinego_internal.conversa_7a_state%ROWTYPE; r maxinego_internal.conversa_7b_runs%ROWTYPE;
 crm boolean; source public.crm_campaign_simulations_pilot%ROWTYPE; valid_template boolean; changed integer; crm_valid boolean; active uuid;
BEGIN
 IF actor IS NULL OR maxinego_internal.conversa_7a_available(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Conversa no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','create','advance','fail','pause','resume') THEN RAISE EXCEPTION 'Acción no válida' USING ERRCODE='22023'; END IF;
 IF p_action='read' THEN
  IF p_run IS NOT NULL OR p_expected IS NOT NULL OR p_template IS NOT NULL OR p_crm_sim IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO conn FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR SHARE;
  IF conn.pilot_enabled IS NOT TRUE THEN RAISE EXCEPTION 'Conversa pausada por SuperAdmin' USING ERRCODE='42501'; END IF;
 ELSE
  -- Share the lock ordering with the 7A connection update; all state transitions are serialized.
  SELECT * INTO conn FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR UPDATE;
  IF conn.pilot_enabled IS NOT TRUE THEN RAISE EXCEPTION 'Conversa pausada por SuperAdmin' USING ERRCODE='42501'; END IF;
  IF p_run IS NULL THEN RAISE EXCEPTION 'Falta identificador de prueba' USING ERRCODE='22023'; END IF;
  SELECT * INTO r FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=p_tenant AND id=p_run FOR UPDATE;
  IF p_action='create' THEN
   IF p_expected IS NOT NULL OR p_template IS NULL THEN RAISE EXCEPTION 'Solicitud de prueba inválida' USING ERRCODE='22023'; END IF;
   IF r.id IS NOT NULL THEN
    IF r.created_by IS DISTINCT FROM actor OR r.template_key IS DISTINCT FROM p_template OR r.crm_simulation_id IS DISTINCT FROM p_crm_sim THEN RAISE EXCEPTION 'Solicitud duplicada no autorizada' USING ERRCODE='42501'; END IF;
   ELSE
    IF (SELECT count(*) FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=p_tenant AND created_at>clock_timestamp()-interval '1 hour') >= 10 THEN RAISE EXCEPTION 'Límite del piloto: 10 campañas por hora' USING ERRCODE='54000'; END IF;
    IF conn.simulated_connected IS NOT TRUE THEN RAISE EXCEPTION 'Conectá la simulación' USING ERRCODE='42501'; END IF;
    IF EXISTS(SELECT 1 FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=p_tenant AND state IN ('running','paused')) THEN RAISE EXCEPTION 'Ya existe una cola activa' USING ERRCODE='40001'; END IF;
    IF NOT EXISTS(SELECT 1 FROM maxinego_internal.conversa_7a_templates WHERE tenant_id=p_tenant AND template_key=p_template AND category='MARKETING' AND simulated_status='approved_demo') THEN RAISE EXCEPTION 'Plantilla de marketing no habilitada para pruebas' USING ERRCODE='42501'; END IF;
    IF NOT EXISTS(SELECT 1 FROM maxinego_internal.conversa_7a_test_recipients WHERE tenant_id=p_tenant AND marketing_permission='granted_demo') THEN RAISE EXCEPTION 'Sin destinatarios ficticios habilitados' USING ERRCODE='22023'; END IF;
    IF p_crm_sim IS NOT NULL THEN
     PERFORM maxinego_internal.crm_pilot_require_locked(p_tenant);
     SELECT s.* INTO source FROM public.crm_campaign_simulations_pilot s JOIN public.crm_campaign_drafts_pilot d ON d.tenant_id=s.tenant_id AND d.id=s.campaign_id AND d.revision=s.campaign_revision WHERE s.tenant_id=p_tenant AND s.id=p_crm_sim AND s.evidence='pilot_simulation_v1' AND s.real_messages=0 FOR SHARE OF d;
     IF NOT FOUND THEN RAISE EXCEPTION 'Referencia CRM ficticia no vigente' USING ERRCODE='40001'; END IF;
     IF EXISTS(SELECT 1 FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=p_tenant AND crm_simulation_id=p_crm_sim) THEN RAISE EXCEPTION 'La simulación CRM ya tiene cola' USING ERRCODE='40001'; END IF;
    END IF;
    INSERT INTO maxinego_internal.conversa_7b_runs(tenant_id,id,template_key,crm_simulation_id,crm_campaign_id,crm_revision,created_by) VALUES(p_tenant,p_run,p_template,p_crm_sim,source.campaign_id,source.campaign_revision,actor);
    INSERT INTO maxinego_internal.conversa_7b_items(tenant_id,run_id,test_key,state,reason)
     SELECT p_tenant,p_run,test_key,CASE WHEN marketing_permission='granted_demo' THEN 'queued' ELSE 'excluded' END,CASE marketing_permission WHEN 'absent_demo' THEN 'missing_demo_permission' WHEN 'revoked_demo' THEN 'revoked_demo_permission' ELSE NULL END FROM maxinego_internal.conversa_7a_test_recipients WHERE tenant_id=p_tenant;
    INSERT INTO maxinego_internal.conversa_7b_events(tenant_id,run_id,test_key,kind,actor) SELECT tenant_id,run_id,test_key,state,actor FROM maxinego_internal.conversa_7b_items WHERE tenant_id=p_tenant AND run_id=p_run;
   END IF;
  ELSE
   IF p_template IS NOT NULL OR p_crm_sim IS NOT NULL OR r.id IS NULL OR p_expected IS DISTINCT FROM r.revision OR r.state='completed' THEN RAISE EXCEPTION 'La cola cambió; actualizá' USING ERRCODE='40001'; END IF;
   IF p_action='pause' THEN
    IF r.state<>'running' THEN RAISE EXCEPTION 'La cola ya está pausada' USING ERRCODE='40001'; END IF;
    UPDATE maxinego_internal.conversa_7b_runs SET state='paused',revision=gen_random_uuid(),changed_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=p_run;
    INSERT INTO maxinego_internal.conversa_7b_events(tenant_id,run_id,kind,actor) VALUES(p_tenant,p_run,'paused',actor);
   ELSE
    IF conn.simulated_connected IS NOT TRUE THEN RAISE EXCEPTION 'Conexión ficticia deshabilitada' USING ERRCODE='42501'; END IF;
    IF (p_action='resume' AND r.state<>'paused') OR (p_action<>'resume' AND r.state<>'running') THEN RAISE EXCEPTION 'La cola está pausada o cambió' USING ERRCODE='40001'; END IF;
    crm_valid:=true;
    IF r.crm_simulation_id IS NOT NULL THEN
     IF maxinego_internal.crm_pilot_available(p_tenant) IS TRUE THEN
      PERFORM maxinego_internal.crm_pilot_require_locked(p_tenant);
      PERFORM 1 FROM public.crm_campaign_simulations_pilot s JOIN public.crm_campaign_drafts_pilot d ON d.tenant_id=s.tenant_id AND d.id=s.campaign_id AND d.revision=s.campaign_revision WHERE s.tenant_id=p_tenant AND s.id=r.crm_simulation_id AND s.campaign_revision=r.crm_revision AND s.evidence='pilot_simulation_v1' AND s.real_messages=0 FOR SHARE OF d;
      crm_valid:=FOUND;
     ELSE
      RAISE EXCEPTION 'CRM pausado o no autorizado' USING ERRCODE='42501';
     END IF;
    END IF;
    IF p_action='resume' THEN
     UPDATE maxinego_internal.conversa_7b_runs SET state='running',revision=gen_random_uuid(),changed_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=p_run;
     INSERT INTO maxinego_internal.conversa_7b_events(tenant_id,run_id,kind,actor) VALUES(p_tenant,p_run,'resumed',actor);
    ELSE
     SELECT EXISTS(SELECT 1 FROM maxinego_internal.conversa_7a_templates WHERE tenant_id=p_tenant AND template_key=r.template_key AND category='MARKETING' AND simulated_status='approved_demo') INTO valid_template;
     -- Revalidate each queued recipient; no phone, CRM membership or real consent ever used.
     WITH moved AS (
      UPDATE maxinego_internal.conversa_7b_items i SET
       state=CASE WHEN i.state='queued' AND (a.marketing_permission<>'granted_demo' OR NOT valid_template OR NOT crm_valid) THEN 'excluded' WHEN p_action='fail' THEN 'failed' WHEN i.state='queued' THEN 'accepted' WHEN i.state='accepted' THEN 'delivered' WHEN i.state='delivered' THEN 'read' ELSE i.state END,
       reason=CASE WHEN i.state='queued' AND a.marketing_permission<>'granted_demo' THEN CASE WHEN a.marketing_permission='revoked_demo' THEN 'revoked_demo_permission' ELSE 'missing_demo_permission' END WHEN i.state='queued' AND NOT valid_template THEN 'template_unavailable' WHEN i.state='queued' AND NOT crm_valid THEN 'crm_reference_changed' WHEN p_action='fail' THEN 'simulated_failure' ELSE NULL END,
       changed_at=clock_timestamp()
      FROM maxinego_internal.conversa_7a_test_recipients a WHERE i.tenant_id=p_tenant AND i.run_id=p_run AND a.tenant_id=i.tenant_id AND a.test_key=i.test_key AND ((p_action='advance' AND i.state IN ('queued','accepted','delivered')) OR (p_action='fail' AND i.state='queued')) RETURNING i.tenant_id,i.run_id,i.test_key,i.state
     ) INSERT INTO maxinego_internal.conversa_7b_events(tenant_id,run_id,test_key,kind,actor) SELECT tenant_id,run_id,test_key,state,actor FROM moved;
     GET DIAGNOSTICS changed=ROW_COUNT;
     IF changed=0 THEN RAISE EXCEPTION 'No hay evento disponible' USING ERRCODE='40001'; END IF;
     UPDATE maxinego_internal.conversa_7b_runs SET state=CASE WHEN EXISTS(SELECT 1 FROM maxinego_internal.conversa_7b_items WHERE tenant_id=p_tenant AND run_id=p_run AND state IN ('queued','accepted','delivered')) THEN 'running' ELSE 'completed' END,revision=gen_random_uuid(),changed_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=p_run;
    END IF;
   END IF;
  END IF;
 END IF;
 crm:=maxinego_internal.crm_pilot_available(p_tenant) IS TRUE;
 IF crm THEN PERFORM maxinego_internal.crm_pilot_require_locked(p_tenant); END IF;
 SELECT id INTO active FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=p_tenant AND state IN ('running','paused');
 RETURN jsonb_build_object('tenant_id',p_tenant,'mode','simulation','connected',conn.simulated_connected,'real_messages',0,'active_id',active,'crm_available',crm,
 'sources',CASE WHEN crm THEN coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.recorded_at DESC,x.id) FROM (SELECT s.id,s.recorded_at,s.selected_count FROM public.crm_campaign_simulations_pilot s JOIN public.crm_campaign_drafts_pilot d ON d.tenant_id=s.tenant_id AND d.id=s.campaign_id AND d.revision=s.campaign_revision WHERE s.tenant_id=p_tenant AND s.evidence='pilot_simulation_v1' AND s.real_messages=0 AND NOT EXISTS(SELECT 1 FROM maxinego_internal.conversa_7b_runs q WHERE q.tenant_id=p_tenant AND q.crm_simulation_id=s.id) ORDER BY s.recorded_at DESC,s.id LIMIT 20) x),'[]'::jsonb) ELSE '[]'::jsonb END,
 'runs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',q.id,'template',q.template_key,'linked_crm',q.crm_simulation_id IS NOT NULL,'state',q.state,'revision',q.revision,'created_at',q.created_at,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('key',i.test_key,'state',i.state,'reason',i.reason) ORDER BY i.test_key) FROM maxinego_internal.conversa_7b_items i WHERE i.tenant_id=p_tenant AND i.run_id=q.id),'[]'::jsonb),'events',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.recorded_at DESC,e.id) FROM (SELECT id,test_key,kind,recorded_at FROM maxinego_internal.conversa_7b_events WHERE tenant_id=p_tenant AND run_id=q.id ORDER BY recorded_at DESC,id LIMIT 30) e),'[]'::jsonb)) ORDER BY (q.state IN ('running','paused')) DESC,q.created_at DESC,q.id) FROM (SELECT * FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=p_tenant ORDER BY (state IN ('running','paused')) DESC,created_at DESC,id LIMIT 10) q),'[]'::jsonb),
 'crm_results',CASE WHEN crm THEN (SELECT jsonb_build_object('runs',count(DISTINCT q.id),'queued',count(*) FILTER(WHERE i.state='queued'),'accepted',count(*) FILTER(WHERE i.state='accepted'),'delivered',count(*) FILTER(WHERE i.state='delivered'),'read',count(*) FILTER(WHERE i.state='read'),'failed',count(*) FILTER(WHERE i.state='failed'),'excluded',count(*) FILTER(WHERE i.state='excluded')) FROM maxinego_internal.conversa_7b_runs q JOIN maxinego_internal.conversa_7b_items i ON i.tenant_id=q.tenant_id AND i.run_id=q.id WHERE q.tenant_id=p_tenant AND q.crm_simulation_id IS NOT NULL) ELSE NULL END);
END
$fn$;
CREATE OR REPLACE FUNCTION maxinego_internal.conversa_7c_inbox(p_tenant uuid,p_action text DEFAULT 'read',p_request uuid DEFAULT NULL,p_test_key text DEFAULT NULL,p_body text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor_id uuid:=auth.uid(); c maxinego_internal.conversa_7a_state%ROWTYPE; existing maxinego_internal.conversa_7c_messages%ROWTYPE;
 body_value text; moment timestamptz; last_in timestamptz; affected uuid[];
BEGIN
 IF actor_id IS NULL OR maxinego_internal.conversa_7a_available(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Conversa no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','incoming','reply','optout','optin') THEN RAISE EXCEPTION 'Acción inválida' USING ERRCODE='22023'; END IF;
 IF p_action='read' THEN
  IF p_request IS NOT NULL OR p_test_key IS NOT NULL OR p_body IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR SHARE;
  IF c.pilot_enabled IS NOT TRUE THEN RAISE EXCEPTION 'Conversa pausada por SuperAdmin' USING ERRCODE='42501'; END IF;
 ELSE
  -- Same lock order as 7B/7A; serializes opt-outs with queued transitions and connection toggles.
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR UPDATE;
  IF c.pilot_enabled IS NOT TRUE THEN RAISE EXCEPTION 'Conversa pausada por SuperAdmin' USING ERRCODE='42501'; END IF;
  IF p_request IS NULL OR p_test_key IS NULL OR NOT EXISTS(SELECT 1 FROM maxinego_internal.conversa_7a_test_recipients WHERE tenant_id=p_tenant AND test_key=p_test_key) THEN RAISE EXCEPTION 'Destinatario ficticio inválido' USING ERRCODE='22023'; END IF;
  IF p_action='reply' THEN
   body_value:=btrim(p_body);
   IF body_value IS NULL OR length(body_value) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Respuesta ficticia inválida' USING ERRCODE='22023'; END IF;
  ELSE
   IF p_body IS NOT NULL THEN RAISE EXCEPTION 'Mensaje entrante sólo de ejemplo' USING ERRCODE='22023'; END IF;
   body_value:=CASE p_action WHEN 'incoming' THEN '¡Hola! Quisiera hacer una consulta de ejemplo.' WHEN 'optout' THEN 'BAJA' ELSE 'ALTA de promociones de prueba' END;
  END IF;
  SELECT * INTO existing FROM maxinego_internal.conversa_7c_messages WHERE tenant_id=p_tenant AND id=p_request;
  IF FOUND THEN
   IF existing.actor IS DISTINCT FROM actor_id OR existing.test_key IS DISTINCT FROM p_test_key OR existing.kind IS DISTINCT FROM p_action OR existing.body IS DISTINCT FROM body_value THEN RAISE EXCEPTION 'Solicitud duplicada no autorizada' USING ERRCODE='42501'; END IF;
  ELSE
   moment:=clock_timestamp();
   -- A real opt-out would never be rate-limited. Here only a new fictional decision is retained.
   IF p_action='optout' AND EXISTS(SELECT 1 FROM maxinego_internal.conversa_7a_test_recipients WHERE tenant_id=p_tenant AND test_key=p_test_key AND marketing_permission='revoked_demo') THEN RAISE EXCEPTION 'La baja ficticia ya está registrada' USING ERRCODE='22023'; END IF;
   IF p_action<>'optout' AND (SELECT count(*) FROM maxinego_internal.conversa_7c_messages WHERE tenant_id=p_tenant AND actor IS NOT NULL AND kind<>'optout' AND recorded_at>moment-interval '1 hour') >= 60 THEN RAISE EXCEPTION 'Límite del piloto: 60 eventos de bandeja por hora' USING ERRCODE='54000'; END IF;
   IF p_action<>'optout' AND c.simulated_connected IS NOT TRUE THEN RAISE EXCEPTION 'Conectá la simulación' USING ERRCODE='42501'; END IF;
   IF p_action='reply' THEN
    SELECT max(recorded_at) INTO last_in FROM maxinego_internal.conversa_7c_messages WHERE tenant_id=p_tenant AND test_key=p_test_key AND kind IN ('incoming','optout','optin');
    IF last_in IS NULL OR last_in>moment OR last_in+interval '24 hours'<=moment THEN RAISE EXCEPTION 'Ventana de atención vencida' USING ERRCODE='42501'; END IF;
   END IF;
   INSERT INTO maxinego_internal.conversa_7c_messages(tenant_id,id,test_key,kind,body,recorded_at,actor) VALUES(p_tenant,p_request,p_test_key,p_action,body_value,moment,actor_id);
   IF p_action='optout' THEN
    UPDATE maxinego_internal.conversa_7a_test_recipients SET marketing_permission='revoked_demo' WHERE tenant_id=p_tenant AND test_key=p_test_key;
    -- Only pending entries are excluded; accepted or terminal history remains intact.
    WITH moved AS (
     UPDATE maxinego_internal.conversa_7b_items SET state='excluded',reason='revoked_demo_permission',changed_at=moment WHERE tenant_id=p_tenant AND test_key=p_test_key AND state='queued' RETURNING tenant_id,run_id,test_key
    ), logged AS (
     INSERT INTO maxinego_internal.conversa_7b_events(tenant_id,run_id,test_key,kind,actor,recorded_at) SELECT tenant_id,run_id,test_key,'excluded',actor_id,moment FROM moved RETURNING run_id
    ) SELECT array_agg(DISTINCT run_id) INTO affected FROM logged;
    IF affected IS NOT NULL THEN
     UPDATE maxinego_internal.conversa_7b_runs q SET state=CASE WHEN EXISTS(SELECT 1 FROM maxinego_internal.conversa_7b_items i WHERE i.tenant_id=p_tenant AND i.run_id=q.id AND i.state IN ('queued','accepted','delivered')) THEN q.state ELSE 'completed' END,revision=gen_random_uuid(),changed_at=moment WHERE q.tenant_id=p_tenant AND q.id=ANY(affected);
    END IF;
   ELSIF p_action='optin' THEN
    -- Explicit fictional re-authorization for future tests only; never requeues historical exclusions.
    UPDATE maxinego_internal.conversa_7a_test_recipients SET marketing_permission='granted_demo' WHERE tenant_id=p_tenant AND test_key=p_test_key;
   END IF;
  END IF;
 END IF;
 moment:=clock_timestamp();
 RETURN jsonb_build_object('tenant_id',p_tenant,'mode','simulation','connected',c.simulated_connected,'real_messages',0,'server_now',moment,'last_request',p_request,
 'threads',coalesce((SELECT jsonb_agg(jsonb_build_object('key',r.test_key,'permission',r.marketing_permission,'last_incoming',x.last_in,'expires_at',x.last_in+interval '24 hours','window_open',coalesce(x.last_in<=moment AND x.last_in+interval '24 hours'>moment,false),'message_count',x.n,'messages',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.recorded_at,m.id) FROM (SELECT id,kind,body,recorded_at FROM maxinego_internal.conversa_7c_messages WHERE tenant_id=p_tenant AND test_key=r.test_key ORDER BY recorded_at DESC,id DESC LIMIT 20) m),'[]'::jsonb)) ORDER BY r.test_key) FROM maxinego_internal.conversa_7a_test_recipients r CROSS JOIN LATERAL (SELECT max(recorded_at) FILTER(WHERE kind IN ('incoming','optout','optin')) AS last_in,count(*) AS n FROM maxinego_internal.conversa_7c_messages WHERE tenant_id=p_tenant AND test_key=r.test_key) x WHERE r.tenant_id=p_tenant),'[]'::jsonb));
END
$fn$;
CREATE FUNCTION maxinego_internal.conversa_7d_admin(p_enabled boolean DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); t CONSTANT uuid:='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'; c maxinego_internal.conversa_7a_state%ROWTYPE; moment timestamptz;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Solo SuperAdmin' USING ERRCODE='42501'; END IF;
 IF p_enabled IS NULL THEN
  IF p_expected IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=t FOR SHARE;
 ELSE
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=t FOR UPDATE;
  IF c.tenant_id IS NULL OR c.pilot_revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'El estado cambió; actualizá' USING ERRCODE='40001'; END IF;
  IF c.pilot_enabled IS DISTINCT FROM p_enabled THEN
   UPDATE maxinego_internal.conversa_7a_state SET pilot_enabled=p_enabled,pilot_revision=gen_random_uuid(),pilot_changed_at=clock_timestamp(),pilot_changed_by=actor WHERE tenant_id=t RETURNING * INTO c;
   INSERT INTO maxinego_internal.conversa_7d_control_events(tenant_id,enabled,changed_at,changed_by) VALUES(t,c.pilot_enabled,c.pilot_changed_at,actor);
  END IF;
 END IF;
 IF c.tenant_id IS NULL THEN RAISE EXCEPTION 'Laboratorio no disponible' USING ERRCODE='42501'; END IF;
 moment:=clock_timestamp();
 RETURN jsonb_build_object('tenant_id',t,'enabled',c.pilot_enabled,'revision',c.pilot_revision,'changed_at',c.pilot_changed_at,'simulated_connected',c.simulated_connected,
 'real_sending_enabled',false,'provider_connected',false,'real_messages',0,
 'templates',(SELECT count(*) FROM maxinego_internal.conversa_7a_templates WHERE tenant_id=t),
 'recipients',(SELECT count(*) FROM maxinego_internal.conversa_7a_test_recipients WHERE tenant_id=t),
 'authorized',(SELECT count(*) FROM maxinego_internal.conversa_7a_test_recipients WHERE tenant_id=t AND marketing_permission='granted_demo'),
 'runs',(SELECT count(*) FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=t),
 'active_runs',(SELECT count(*) FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=t AND state IN ('running','paused')),
 'queue_events',(SELECT count(*) FROM maxinego_internal.conversa_7b_events WHERE tenant_id=t),
 'inbox_events',(SELECT count(*) FROM maxinego_internal.conversa_7c_messages WHERE tenant_id=t),
 'optouts',(SELECT count(*) FROM maxinego_internal.conversa_7c_messages WHERE tenant_id=t AND kind='optout'),
 'runs_hour',(SELECT count(*) FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=t AND created_at>moment-interval '1 hour'),
 'inbox_hour',(SELECT count(*) FROM maxinego_internal.conversa_7c_messages m WHERE m.tenant_id=t AND m.actor IS NOT NULL AND kind<>'optout' AND recorded_at>moment-interval '1 hour'),
 'run_limit',10,'inbox_limit',60,
 'events',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.changed_at DESC,x.id) FROM (SELECT id,enabled,changed_at FROM maxinego_internal.conversa_7d_control_events WHERE tenant_id=t ORDER BY changed_at DESC,id LIMIT 20) x),'[]'::jsonb));
END
$fn$;
CREATE FUNCTION public.conversa_7d_admin(p_enabled boolean DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.conversa_7d_admin(p_enabled,p_expected);
$fn$;
REVOKE ALL ON FUNCTION public.conversa_7d_admin(boolean,uuid),maxinego_internal.conversa_7d_admin(boolean,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.conversa_7d_admin(boolean,uuid),maxinego_internal.conversa_7d_admin(boolean,uuid) TO authenticated;
