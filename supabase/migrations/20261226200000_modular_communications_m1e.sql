-- M1E: independent CRM/Conversa/Connect simulation. No real contact, token, WABA, message or provider call.
SET LOCAL lock_timeout='4s';
CREATE TABLE maxinego_internal.modular_connect_demo(
 workspace_id uuid PRIMARY KEY REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 state text NOT NULL CHECK(state IN('simulated','paused')),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 updated_by uuid NOT NULL REFERENCES auth.users(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE maxinego_internal.modular_comm_recipients(
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 profile_id uuid,
 alias_no int NOT NULL CHECK(alias_no BETWEEN 1 AND 200),
 segment text NOT NULL DEFAULT 'new' CHECK(segment IN('new','frequent','vip','inactive')),
 consent boolean NOT NULL DEFAULT false,
 consent_version text NOT NULL DEFAULT 'M1E-DEMO-1' CHECK(consent_version='M1E-DEMO-1'),
 updated_by uuid NOT NULL REFERENCES auth.users(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,alias_no), UNIQUE(workspace_id,profile_id),
 FOREIGN KEY(workspace_id,profile_id) REFERENCES maxinego_internal.modular_customer_profiles(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE maxinego_internal.modular_comm_campaigns(
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 id uuid NOT NULL,
 origin text NOT NULL CHECK(origin IN('crm','conversa')),
 template text NOT NULL CHECK(template IN('promo_demo','confirmacion_demo','codigo_demo')),
 audience text NOT NULL CHECK(audience IN('all','new','frequent','vip','inactive')),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN('draft','queued','paused','completed')),
 created_by uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(workspace_id,id),
 CHECK(origin='crm' OR audience='all')
);
CREATE TABLE maxinego_internal.modular_comm_queue(
 workspace_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL,recipient_id uuid NOT NULL,
 state text NOT NULL CHECK(state IN('pending','delivered_demo','read_demo','failed_demo','excluded')),
 updated_by uuid NOT NULL REFERENCES auth.users(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,campaign_id,recipient_id),
 FOREIGN KEY(workspace_id,campaign_id) REFERENCES maxinego_internal.modular_comm_campaigns(workspace_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,recipient_id) REFERENCES maxinego_internal.modular_comm_recipients(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE maxinego_internal.modular_comm_inbox(
 workspace_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 recipient_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('reply_demo','optout_demo')),
 happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 responded_at timestamptz,actor_id uuid NOT NULL REFERENCES auth.users(id),
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,recipient_id) REFERENCES maxinego_internal.modular_comm_recipients(workspace_id,id) ON DELETE RESTRICT,
 CHECK(kind='reply_demo' OR responded_at IS NULL)
);
CREATE TABLE maxinego_internal.modular_comm_audit(
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 id uuid NOT NULL DEFAULT gen_random_uuid(),entity_id uuid,
 action text NOT NULL CHECK(action IN('connect','pause_connection','recipient','permission','segment','draft','queue','pause_campaign','resume_campaign','simulate','inbound','respond')),
 actor_id uuid NOT NULL REFERENCES auth.users(id),happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(workspace_id,id)
);
CREATE INDEX modular_comm_queue_pending ON maxinego_internal.modular_comm_queue(workspace_id,campaign_id,state);
CREATE INDEX modular_comm_audit_recent ON maxinego_internal.modular_comm_audit(workspace_id,happened_at DESC);
ALTER TABLE maxinego_internal.modular_connect_demo ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_comm_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_comm_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_comm_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_comm_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_comm_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.modular_connect_demo,maxinego_internal.modular_comm_recipients,maxinego_internal.modular_comm_campaigns,maxinego_internal.modular_comm_queue,maxinego_internal.modular_comm_inbox,maxinego_internal.modular_comm_audit FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER modular_comm_audit_immutable BEFORE UPDATE OR DELETE ON maxinego_internal.modular_comm_audit FOR EACH ROW EXECUTE FUNCTION maxinego_internal.modular_workspace_audit_immutable();
CREATE FUNCTION maxinego_internal.modular_communications_m1e(p_workspace uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='4s' AS $$
DECLARE actor uuid:=auth.uid();wid uuid;w jsonb;crm boolean;conversa boolean;connect boolean;ready boolean;
 conn maxinego_internal.modular_connect_demo%rowtype;recipient maxinego_internal.modular_comm_recipients%rowtype;
 campaign maxinego_internal.modular_comm_campaigns%rowtype;job maxinego_internal.modular_comm_queue%rowtype;inbound maxinego_internal.modular_comm_inbox%rowtype;
 rid uuid;cid uuid;pid uuid;entity uuid;ord int;origin_key text;target_state text;allowed text[];
BEGIN
 IF actor IS NULL OR p_action IS NULL OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>3000 THEN RAISE EXCEPTION 'M1E_INVALID' USING ERRCODE='22023'; END IF;
 IF p_workspace IS NULL THEN w:=maxinego_internal.modular_my_workspace();ELSE w:=maxinego_internal.modular_workspace_admin(p_workspace,'read','{}'::jsonb);END IF;
 IF w IS NULL THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
 wid:=(w->>'id')::uuid;PERFORM 1 FROM maxinego_internal.modular_workspaces WHERE id=wid FOR UPDATE;
 IF p_workspace IS NULL THEN w:=maxinego_internal.modular_my_workspace();ELSE w:=maxinego_internal.modular_workspace_admin(p_workspace,'read','{}'::jsonb);END IF;
 IF w IS NULL OR w->>'id' IS DISTINCT FROM wid::text OR w->>'status' IS DISTINCT FROM 'configured' OR w->'pilot_only' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
 crm:=coalesce(w->'assigned' ? 'crm',false);conversa:=coalesce(w->'assigned' ? 'conversa',false);connect:=coalesce(w->'assigned' ? 'connect',false);
 IF NOT(crm OR conversa OR connect) THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
 SELECT * INTO conn FROM maxinego_internal.modular_connect_demo WHERE workspace_id=wid;
 ready:=conversa AND connect AND coalesce(conn.state='simulated',false);
 IF p_action='read' THEN
  RETURN jsonb_build_object('workspace_id',wid,'simulation',true,'real_sends',0,'crm',crm,'conversa',conversa,'connect',connect,'ready',ready,
   'connection',CASE WHEN connect AND conn.workspace_id IS NOT NULL THEN jsonb_build_object('state',conn.state,'revision',conn.revision) ELSE NULL END,
   'profiles',CASE WHEN crm THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'alias',p.alias_no) ORDER BY p.alias_no) FROM maxinego_internal.modular_customer_profiles p WHERE p.workspace_id=wid),'[]'::jsonb) ELSE '[]'::jsonb END,
   'recipients',CASE WHEN crm OR conversa THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'alias',r.alias_no,'profile_id',CASE WHEN crm THEN r.profile_id ELSE NULL END,'segment',CASE WHEN crm THEN r.segment ELSE 'new' END,'consent',r.consent) ORDER BY r.alias_no) FROM maxinego_internal.modular_comm_recipients r WHERE r.workspace_id=wid AND ((crm AND r.profile_id IS NOT NULL) OR (conversa AND r.profile_id IS NULL))),'[]'::jsonb) ELSE '[]'::jsonb END,
   'campaigns',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'origin',c.origin,'template',c.template,'audience',c.audience,'state',c.state,'pending',(SELECT count(*) FROM maxinego_internal.modular_comm_queue q WHERE q.workspace_id=wid AND q.campaign_id=c.id AND q.state='pending'),'delivered',(SELECT count(*) FROM maxinego_internal.modular_comm_queue q WHERE q.workspace_id=wid AND q.campaign_id=c.id AND q.state IN('delivered_demo','read_demo')),'excluded',(SELECT count(*) FROM maxinego_internal.modular_comm_queue q WHERE q.workspace_id=wid AND q.campaign_id=c.id AND q.state='excluded')) ORDER BY c.created_at DESC) FROM maxinego_internal.modular_comm_campaigns c WHERE c.workspace_id=wid AND ((crm AND c.origin='crm') OR (conversa AND c.origin='conversa'))),'[]'::jsonb),
   'queue',CASE WHEN conversa THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',q.id,'campaign_id',q.campaign_id,'recipient_id',q.recipient_id,'state',q.state) ORDER BY q.updated_at DESC) FROM (SELECT q.* FROM maxinego_internal.modular_comm_queue q JOIN maxinego_internal.modular_comm_campaigns c ON c.workspace_id=q.workspace_id AND c.id=q.campaign_id JOIN maxinego_internal.modular_comm_recipients r ON r.workspace_id=q.workspace_id AND r.id=q.recipient_id WHERE q.workspace_id=wid AND (c.origin='conversa' OR crm) AND (r.profile_id IS NULL OR crm) ORDER BY q.updated_at DESC LIMIT 200) q),'[]'::jsonb) ELSE '[]'::jsonb END,
   'inbox',CASE WHEN conversa THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'recipient_id',i.recipient_id,'kind',i.kind,'responded',i.responded_at IS NOT NULL,'window_open',i.happened_at>=clock_timestamp()-interval '24 hours') ORDER BY i.happened_at DESC) FROM (SELECT i.* FROM maxinego_internal.modular_comm_inbox i JOIN maxinego_internal.modular_comm_recipients r ON r.workspace_id=i.workspace_id AND r.id=i.recipient_id WHERE i.workspace_id=wid AND (r.profile_id IS NULL OR crm) ORDER BY i.happened_at DESC LIMIT 100) i),'[]'::jsonb) ELSE '[]'::jsonb END,
   'audit_count',(SELECT count(*) FROM maxinego_internal.modular_comm_audit WHERE workspace_id=wid));
 END IF;
 IF p_input->>'confirmation' IS DISTINCT FROM 'M1E-SIMULACION-SIN-ENVIOS' THEN RAISE EXCEPTION 'M1E_CONFIRM' USING ERRCODE='22023'; END IF;
 allowed:=CASE p_action
 WHEN 'connect' THEN ARRAY['confirmation','meta_pending','simulation_only','no_credentials','revision']
 WHEN 'pause_connection' THEN ARRAY['confirmation','revision']
 WHEN 'recipient' THEN ARRAY['confirmation','recipient_id','profile_id']
 WHEN 'permission' THEN ARRAY['confirmation','recipient_id','consent']
 WHEN 'segment' THEN ARRAY['confirmation','recipient_id','segment']
 WHEN 'draft' THEN ARRAY['confirmation','campaign_id','origin','template','audience']
 WHEN 'queue' THEN ARRAY['confirmation','campaign_id']
 WHEN 'pause_campaign' THEN ARRAY['confirmation','campaign_id']
 WHEN 'resume_campaign' THEN ARRAY['confirmation','campaign_id']
 WHEN 'simulate' THEN ARRAY['confirmation','queue_id','outcome']
 WHEN 'inbound' THEN ARRAY['confirmation','recipient_id','kind']
 WHEN 'respond' THEN ARRAY['confirmation','inbox_id'] ELSE NULL END;
 IF allowed IS NULL OR (p_input-allowed)<>'{}'::jsonb THEN RAISE EXCEPTION 'M1E_INVALID' USING ERRCODE='22023'; END IF;
 IF p_action IN('connect','pause_connection') THEN
  IF NOT connect OR (p_input->>'revision') IS DISTINCT FROM conn.revision::text THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
  IF p_action='connect' THEN
   IF p_input->'meta_pending' IS DISTINCT FROM 'true'::jsonb OR p_input->'simulation_only' IS DISTINCT FROM 'true'::jsonb OR p_input->'no_credentials' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'M1E_CONFIRM' USING ERRCODE='22023'; END IF;
   INSERT INTO maxinego_internal.modular_connect_demo(workspace_id,state,updated_by) VALUES(wid,'simulated',actor) ON CONFLICT(workspace_id) DO UPDATE SET state='simulated',revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor;
  ELSE
   IF conn.state IS DISTINCT FROM 'simulated' THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
   UPDATE maxinego_internal.modular_connect_demo SET state='paused',revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor WHERE workspace_id=wid;
  END IF;
 ELSIF p_action='recipient' THEN
  rid:=(p_input->>'recipient_id')::uuid;pid:=(p_input->>'profile_id')::uuid;
  IF rid IS NULL OR (pid IS NULL AND (NOT conversa OR crm)) OR (pid IS NOT NULL AND (NOT crm OR NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_customer_profiles p WHERE p.workspace_id=wid AND p.id=pid))) THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
  SELECT * INTO recipient FROM maxinego_internal.modular_comm_recipients WHERE workspace_id=wid AND id=rid;
  IF recipient.id IS NOT NULL THEN
   IF recipient.profile_id IS DISTINCT FROM pid THEN RAISE EXCEPTION 'M1E_INVALID' USING ERRCODE='22023'; END IF;RETURN jsonb_build_object('ok',true,'replayed',true);
  END IF;
  SELECT coalesce(max(alias_no),0)+1 INTO ord FROM maxinego_internal.modular_comm_recipients WHERE workspace_id=wid;
  IF ord>200 THEN RAISE EXCEPTION 'M1E_LIMIT' USING ERRCODE='22023'; END IF;
  INSERT INTO maxinego_internal.modular_comm_recipients(workspace_id,id,profile_id,alias_no,updated_by) VALUES(wid,rid,pid,ord,actor);entity:=rid;
 ELSIF p_action IN('permission','segment','inbound') THEN
  rid:=(p_input->>'recipient_id')::uuid;SELECT * INTO recipient FROM maxinego_internal.modular_comm_recipients WHERE workspace_id=wid AND id=rid FOR UPDATE;
  IF recipient.id IS NULL OR (recipient.profile_id IS NULL AND NOT conversa) OR (recipient.profile_id IS NOT NULL AND NOT crm) THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
  entity:=rid;
  IF p_action='permission' THEN
   IF jsonb_typeof(p_input->'consent') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'M1E_INVALID' USING ERRCODE='22023'; END IF;
   UPDATE maxinego_internal.modular_comm_recipients SET consent=(p_input->>'consent')::boolean,updated_by=actor,updated_at=clock_timestamp() WHERE workspace_id=wid AND id=rid;
  ELSIF p_action='segment' THEN
   IF NOT crm OR recipient.profile_id IS NULL OR (p_input->>'segment') NOT IN('new','frequent','vip','inactive') THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
   UPDATE maxinego_internal.modular_comm_recipients SET segment=p_input->>'segment',updated_by=actor,updated_at=clock_timestamp() WHERE workspace_id=wid AND id=rid;
  ELSE
   IF NOT conversa OR (p_input->>'kind') NOT IN('reply_demo','optout_demo') OR (SELECT count(*) FROM maxinego_internal.modular_comm_inbox WHERE workspace_id=wid)>=1000 THEN RAISE EXCEPTION 'M1E_INVALID' USING ERRCODE='22023'; END IF;
   -- Inbound opt-out can be simulated even while connection paused; no provider traffic.
   INSERT INTO maxinego_internal.modular_comm_inbox(workspace_id,recipient_id,kind,actor_id) VALUES(wid,rid,p_input->>'kind',actor);
   IF p_input->>'kind'='optout_demo' THEN UPDATE maxinego_internal.modular_comm_recipients SET consent=false,updated_by=actor,updated_at=clock_timestamp() WHERE workspace_id=wid AND id=rid;END IF;
  END IF;
  IF (p_action='permission' AND p_input->'consent'='false'::jsonb) OR (p_action='inbound' AND p_input->>'kind'='optout_demo') THEN
   UPDATE maxinego_internal.modular_comm_queue SET state='excluded',updated_by=actor,updated_at=clock_timestamp() WHERE workspace_id=wid AND recipient_id=rid AND state='pending';
  END IF;
 ELSIF p_action='draft' THEN
  cid:=(p_input->>'campaign_id')::uuid;origin_key:=p_input->>'origin';
  IF cid IS NULL OR origin_key IS NULL OR origin_key NOT IN('crm','conversa') OR (origin_key='crm' AND NOT crm) OR (origin_key='conversa' AND NOT conversa)
  OR (p_input->>'template') NOT IN('promo_demo','confirmacion_demo','codigo_demo') OR (p_input->>'audience') NOT IN('all','new','frequent','vip','inactive') OR (origin_key='conversa' AND p_input->>'audience'<>'all') THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
  SELECT * INTO campaign FROM maxinego_internal.modular_comm_campaigns WHERE workspace_id=wid AND id=cid;
  IF campaign.id IS NOT NULL THEN
   IF campaign.origin IS DISTINCT FROM origin_key OR campaign.template IS DISTINCT FROM p_input->>'template' OR campaign.audience IS DISTINCT FROM p_input->>'audience' THEN RAISE EXCEPTION 'M1E_INVALID' USING ERRCODE='22023'; END IF;
   RETURN jsonb_build_object('ok',true,'replayed',true);
  END IF;
  IF (SELECT count(*) FROM maxinego_internal.modular_comm_campaigns WHERE workspace_id=wid)>=100 THEN RAISE EXCEPTION 'M1E_LIMIT' USING ERRCODE='22023'; END IF;
  INSERT INTO maxinego_internal.modular_comm_campaigns(workspace_id,id,origin,template,audience,created_by) VALUES(wid,cid,origin_key,p_input->>'template',p_input->>'audience',actor);entity:=cid;
 ELSIF p_action IN('queue','pause_campaign','resume_campaign','simulate') THEN
  IF NOT conversa THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
  IF p_action='simulate' THEN
   SELECT * INTO job FROM maxinego_internal.modular_comm_queue WHERE workspace_id=wid AND id=(p_input->>'queue_id')::uuid;
   cid:=job.campaign_id;entity:=job.id;
  ELSE cid:=(p_input->>'campaign_id')::uuid;entity:=cid;END IF;
  SELECT * INTO campaign FROM maxinego_internal.modular_comm_campaigns WHERE workspace_id=wid AND id=cid FOR UPDATE;
  IF campaign.id IS NULL OR (campaign.origin='crm' AND NOT crm) THEN RAISE EXCEPTION 'M1E_DENIED' USING ERRCODE='42501'; END IF;
  IF p_action<>'pause_campaign' AND NOT ready THEN RAISE EXCEPTION 'M1E_CONNECT_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_action='queue' THEN
   IF campaign.state<>'draft' THEN RAISE EXCEPTION 'M1E_STATE' USING ERRCODE='22023'; END IF;
   IF NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_comm_recipients r WHERE r.workspace_id=wid AND ((campaign.origin='crm' AND r.profile_id IS NOT NULL) OR (campaign.origin='conversa' AND (r.profile_id IS NULL OR crm))) AND (campaign.audience='all' OR r.segment=campaign.audience)) THEN RAISE EXCEPTION 'M1E_EMPTY' USING ERRCODE='22023'; END IF;
   INSERT INTO maxinego_internal.modular_comm_queue(workspace_id,campaign_id,recipient_id,state,updated_by)
   SELECT wid,cid,r.id,CASE WHEN r.consent THEN 'pending' ELSE 'excluded' END,actor FROM maxinego_internal.modular_comm_recipients r WHERE r.workspace_id=wid AND ((campaign.origin='crm' AND r.profile_id IS NOT NULL) OR (campaign.origin='conversa' AND (r.profile_id IS NULL OR crm))) AND (campaign.audience='all' OR r.segment=campaign.audience);
   UPDATE maxinego_internal.modular_comm_campaigns SET state='queued' WHERE workspace_id=wid AND id=cid;
  ELSIF p_action='pause_campaign' AND campaign.state='queued' THEN UPDATE maxinego_internal.modular_comm_campaigns SET state='paused' WHERE workspace_id=wid AND id=cid;
  ELSIF p_action='resume_campaign' AND campaign.state='paused' THEN UPDATE maxinego_internal.modular_comm_campaigns SET state='queued' WHERE workspace_id=wid AND id=cid;
  ELSIF p_action='simulate' THEN
   target_state:=p_input->>'outcome';SELECT * INTO recipient FROM maxinego_internal.modular_comm_recipients WHERE workspace_id=wid AND id=job.recipient_id;
   IF recipient.id IS NULL OR (recipient.profile_id IS NOT NULL AND NOT crm) OR NOT recipient.consent OR campaign.state NOT IN('queued','completed') OR NOT coalesce((job.state='pending' AND target_state IN('delivered_demo','failed_demo')) OR (job.state='delivered_demo' AND target_state='read_demo'),false) THEN RAISE EXCEPTION 'M1E_STATE' USING ERRCODE='22023'; END IF;
   UPDATE maxinego_internal.modular_comm_queue SET state=target_state,updated_by=actor,updated_at=clock_timestamp() WHERE workspace_id=wid AND id=job.id;
  ELSE RAISE EXCEPTION 'M1E_STATE' USING ERRCODE='22023'; END IF;
 ELSIF p_action='respond' THEN
  IF NOT ready THEN RAISE EXCEPTION 'M1E_CONNECT_REQUIRED' USING ERRCODE='42501'; END IF;
  SELECT * INTO inbound FROM maxinego_internal.modular_comm_inbox WHERE workspace_id=wid AND id=(p_input->>'inbox_id')::uuid FOR UPDATE;
  SELECT * INTO recipient FROM maxinego_internal.modular_comm_recipients WHERE workspace_id=wid AND id=inbound.recipient_id;
  IF inbound.id IS NULL OR inbound.kind<>'reply_demo' OR inbound.responded_at IS NOT NULL OR inbound.happened_at<clock_timestamp()-interval '24 hours' OR NOT coalesce(recipient.consent,false) OR (recipient.profile_id IS NOT NULL AND NOT crm) THEN RAISE EXCEPTION 'M1E_WINDOW' USING ERRCODE='22023'; END IF;
  UPDATE maxinego_internal.modular_comm_inbox SET responded_at=clock_timestamp() WHERE workspace_id=wid AND id=inbound.id;entity:=inbound.id;
 ELSE RAISE EXCEPTION 'M1E_INVALID' USING ERRCODE='22023'; END IF;
 -- A campaign with only exclusions or terminal simulated outcomes is complete. Never reschedule a recipient.
 UPDATE maxinego_internal.modular_comm_campaigns c SET state='completed' WHERE c.workspace_id=wid AND c.state IN('queued','paused') AND NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_comm_queue q WHERE q.workspace_id=wid AND q.campaign_id=c.id AND q.state='pending');
 INSERT INTO maxinego_internal.modular_comm_audit(workspace_id,entity_id,action,actor_id) VALUES(wid,entity,p_action,actor);
 RETURN jsonb_build_object('ok',true,'simulation',true,'real_sends',0);
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_communications_m1e(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.modular_communications_m1e(uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.modular_communications_m1e(p_workspace uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT maxinego_internal.modular_communications_m1e(p_workspace,p_action,p_input)$$;
REVOKE ALL ON FUNCTION public.modular_communications_m1e(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.modular_communications_m1e(uuid,text,jsonb) TO authenticated;
