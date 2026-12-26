-- 7C laboratory-only inbox. Synthetic content; no provider/webhooks.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.conversa_7c_messages(
 tenant_id uuid NOT NULL,id uuid NOT NULL,test_key text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('incoming','reply','optout','optin')),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 500),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),actor uuid,
 evidence text NOT NULL DEFAULT 'simulation' CHECK(evidence='simulation'),real_messages integer NOT NULL DEFAULT 0 CHECK(real_messages=0),
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,test_key) REFERENCES maxinego_internal.conversa_7a_test_recipients(tenant_id,test_key) ON DELETE CASCADE,
 CHECK(kind<>'reply' OR actor IS NOT NULL)
);
CREATE INDEX conversa_7c_recent ON maxinego_internal.conversa_7c_messages(tenant_id,test_key,recorded_at DESC,id);
CREATE INDEX conversa_7c_inbound ON maxinego_internal.conversa_7c_messages(tenant_id,test_key,recorded_at DESC) WHERE kind IN ('incoming','optout','optin');
ALTER TABLE maxinego_internal.conversa_7c_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.conversa_7c_messages FROM PUBLIC,anon,authenticated,service_role;
-- Initial demonstration: open, expired, and no incoming messages.
INSERT INTO maxinego_internal.conversa_7c_messages(tenant_id,id,test_key,kind,body,recorded_at)
 SELECT r.tenant_id,gen_random_uuid(),r.test_key,'incoming',CASE r.test_key WHEN 'demo_a' THEN '¡Hola! Quisiera consultar disponibilidad de ejemplo.' ELSE 'Hola, quisiera información de prueba.' END,clock_timestamp()-CASE r.test_key WHEN 'demo_a' THEN interval '2 hours' ELSE interval '30 hours' END
 FROM maxinego_internal.conversa_7a_test_recipients r WHERE r.test_key IN ('demo_a','demo_b');
CREATE FUNCTION maxinego_internal.conversa_7c_inbox(p_tenant uuid,p_action text DEFAULT 'read',p_request uuid DEFAULT NULL,p_test_key text DEFAULT NULL,p_body text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor_id uuid:=auth.uid(); c maxinego_internal.conversa_7a_state%ROWTYPE; existing maxinego_internal.conversa_7c_messages%ROWTYPE;
 body_value text; moment timestamptz; last_in timestamptz; affected uuid[];
BEGIN
 IF actor_id IS NULL OR maxinego_internal.conversa_7a_available(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Conversa no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','incoming','reply','optout','optin') THEN RAISE EXCEPTION 'Acción inválida' USING ERRCODE='22023'; END IF;
 IF p_action='read' THEN
  IF p_request IS NOT NULL OR p_test_key IS NOT NULL OR p_body IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant;
 ELSE
  -- Same lock order as 7B/7A; serializes opt-outs with queued transitions and connection toggles.
  SELECT * INTO c FROM maxinego_internal.conversa_7a_state WHERE tenant_id=p_tenant FOR UPDATE;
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
CREATE FUNCTION public.conversa_7c_inbox(p_tenant uuid,p_action text DEFAULT 'read',p_request uuid DEFAULT NULL,p_test_key text DEFAULT NULL,p_body text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$ SELECT maxinego_internal.conversa_7c_inbox(p_tenant,p_action,p_request,p_test_key,p_body); $fn$;
REVOKE ALL ON FUNCTION public.conversa_7c_inbox(uuid,text,uuid,text,text),maxinego_internal.conversa_7c_inbox(uuid,text,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.conversa_7c_inbox(uuid,text,uuid,text,text),maxinego_internal.conversa_7c_inbox(uuid,text,uuid,text,text) TO authenticated;
