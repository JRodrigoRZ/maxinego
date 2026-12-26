-- 7B: persistent, explicitly fake delivery-state machine. No provider, worker or HTTP.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.conversa_7b_runs (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.conversa_7a_state(tenant_id) ON DELETE CASCADE,
 id uuid NOT NULL,
 template_key text NOT NULL,
 crm_simulation_id uuid,
 crm_campaign_id uuid,
 crm_revision uuid,
 state text NOT NULL DEFAULT 'running' CHECK(state IN ('running','paused','completed')),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_by uuid NOT NULL,
 real_messages integer NOT NULL DEFAULT 0 CHECK(real_messages=0),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,crm_simulation_id),
 FOREIGN KEY(tenant_id,template_key) REFERENCES maxinego_internal.conversa_7a_templates(tenant_id,template_key),
 CHECK((crm_simulation_id IS NULL AND crm_campaign_id IS NULL AND crm_revision IS NULL) OR (crm_simulation_id IS NOT NULL AND crm_campaign_id IS NOT NULL AND crm_revision IS NOT NULL))
);
CREATE UNIQUE INDEX conversa_7b_one_active ON maxinego_internal.conversa_7b_runs(tenant_id) WHERE state IN ('running','paused');
CREATE INDEX conversa_7b_recent ON maxinego_internal.conversa_7b_runs(tenant_id,created_at DESC,id);
CREATE TABLE maxinego_internal.conversa_7b_items (
 tenant_id uuid NOT NULL, run_id uuid NOT NULL, test_key text NOT NULL,
 state text NOT NULL CHECK(state IN ('queued','accepted','delivered','read','failed','excluded')),
 reason text CHECK(reason IN ('missing_demo_permission','revoked_demo_permission','template_unavailable','crm_reference_changed','simulated_failure')),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,run_id,test_key),
 FOREIGN KEY(tenant_id,run_id) REFERENCES maxinego_internal.conversa_7b_runs(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,test_key) REFERENCES maxinego_internal.conversa_7a_test_recipients(tenant_id,test_key)
);
CREATE TABLE maxinego_internal.conversa_7b_events (
 tenant_id uuid NOT NULL,run_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 test_key text, kind text NOT NULL CHECK(kind IN ('queued','accepted','delivered','read','failed','excluded','paused','resumed')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),actor uuid NOT NULL,
 PRIMARY KEY(tenant_id,run_id,id), FOREIGN KEY(tenant_id,run_id) REFERENCES maxinego_internal.conversa_7b_runs(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,run_id,test_key) REFERENCES maxinego_internal.conversa_7b_items(tenant_id,run_id,test_key),
 CHECK((test_key IS NULL AND kind IN ('paused','resumed')) OR (test_key IS NOT NULL AND kind NOT IN ('paused','resumed')))
);
CREATE UNIQUE INDEX conversa_7b_item_event_once ON maxinego_internal.conversa_7b_events(tenant_id,run_id,test_key,kind) WHERE test_key IS NOT NULL;
ALTER TABLE maxinego_internal.conversa_7b_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.conversa_7b_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.conversa_7b_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.conversa_7b_runs,maxinego_internal.conversa_7b_items,maxinego_internal.conversa_7b_events FROM PUBLIC,anon,authenticated,service_role;

-- Only explicit simulator actions, serialized on the 7A connection row. No automation.
CREATE FUNCTION maxinego_internal.conversa_7b_queue(p_tenant uuid,p_action text DEFAULT 'read',p_run uuid DEFAULT NULL,p_expected uuid DEFAULT NULL,p_template text DEFAULT NULL,p_crm_sim uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); conn maxinego_internal.conversa_7a_state%ROWTYPE; r maxinego_internal.conversa_7b_runs%ROWTYPE;
 crm boolean; source public.crm_campaign_simulations_pilot%ROWTYPE; valid_template boolean; changed integer; crm_valid boolean; active uuid;
BEGIN
 IF actor IS NULL OR maxinego_internal.conversa_7a_available(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Conversa no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','create','advance','fail','pause','resume') THEN RAISE EXCEPTION 'Acción no válida' USING ERRCODE='22023'; END IF;
 IF p_action='read' THEN
  IF p_run IS NOT NULL OR p_expected IS NOT NULL OR p_template IS NOT NULL OR p_crm_sim IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO conn FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant;
 ELSE
  -- Share the lock ordering with the 7A connection update; all state transitions are serialized.
  SELECT * INTO conn FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR UPDATE;
  IF p_run IS NULL THEN RAISE EXCEPTION 'Falta identificador de prueba' USING ERRCODE='22023'; END IF;
  SELECT * INTO r FROM maxinego_internal.conversa_7b_runs WHERE tenant_id=p_tenant AND id=p_run FOR UPDATE;
  IF p_action='create' THEN
   IF p_expected IS NOT NULL OR p_template IS NULL THEN RAISE EXCEPTION 'Solicitud de prueba inválida' USING ERRCODE='22023'; END IF;
   IF r.id IS NOT NULL THEN
    IF r.created_by IS DISTINCT FROM actor OR r.template_key IS DISTINCT FROM p_template OR r.crm_simulation_id IS DISTINCT FROM p_crm_sim THEN RAISE EXCEPTION 'Solicitud duplicada no autorizada' USING ERRCODE='42501'; END IF;
   ELSE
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
CREATE FUNCTION public.conversa_7b_queue(p_tenant uuid,p_action text DEFAULT 'read',p_run uuid DEFAULT NULL,p_expected uuid DEFAULT NULL,p_template text DEFAULT NULL,p_crm_sim uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$ SELECT maxinego_internal.conversa_7b_queue(p_tenant,p_action,p_run,p_expected,p_template,p_crm_sim); $fn$;
REVOKE ALL ON FUNCTION public.conversa_7b_queue(uuid,text,uuid,uuid,text,uuid),maxinego_internal.conversa_7b_queue(uuid,text,uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.conversa_7b_queue(uuid,text,uuid,uuid,text,uuid),maxinego_internal.conversa_7b_queue(uuid,text,uuid,uuid,text,uuid) TO authenticated;
