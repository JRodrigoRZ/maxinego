-- Connect 8A: private, laboratory-only preparation register; no provider integration or credentials.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.connect_8a_state (
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 enabled boolean NOT NULL DEFAULT true,
 prepared_keys text[] NOT NULL DEFAULT '{}' CHECK(prepared_keys <@ ARRAY['portfolio','business','privacy','videos','review_package']::text[] AND array_position(prepared_keys,NULL) IS NULL AND cardinality(prepared_keys)<=5),
 revision uuid NOT NULL DEFAULT gen_random_uuid(), changed_at timestamptz NOT NULL DEFAULT clock_timestamp(), changed_by uuid,
 mode text NOT NULL DEFAULT 'preparation' CHECK(mode='preparation'),
 provider_connected boolean NOT NULL DEFAULT false CHECK(NOT provider_connected),
 real_sending_enabled boolean NOT NULL DEFAULT false CHECK(NOT real_sending_enabled)
);
CREATE TABLE maxinego_internal.connect_8a_events (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.connect_8a_state(tenant_id) ON DELETE CASCADE,
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK(kind IN ('pause','resume','prepare','unprepare')),
 task_key text CHECK(task_key IN ('portfolio','business','privacy','videos','review_package')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), actor uuid NOT NULL,
 CHECK((kind IN ('prepare','unprepare') AND task_key IS NOT NULL) OR(kind IN ('pause','resume') AND task_key IS NULL))
);
CREATE INDEX connect_8a_events_recent ON maxinego_internal.connect_8a_events(tenant_id,recorded_at DESC,id);
ALTER TABLE maxinego_internal.connect_8a_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.connect_8a_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.connect_8a_state,maxinego_internal.connect_8a_events FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO maxinego_internal.connect_8a_state(tenant_id) SELECT id FROM public.stores WHERE id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
CREATE FUNCTION maxinego_internal.connect_8a_available(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce(p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND auth.uid() IS NOT NULL AND maxinego_internal.is_tenant_admin(p_tenant) IS TRUE
 AND EXISTS(SELECT 1 FROM maxinego_internal.connect_8a_state WHERE tenant_id=p_tenant AND enabled AND NOT provider_connected AND NOT real_sending_enabled),false);
$fn$;
CREATE FUNCTION public.connect_8a_available(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.connect_8a_available(p_tenant);
$fn$;
CREATE FUNCTION maxinego_internal.connect_8a_snapshot(p_tenant uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE c maxinego_internal.connect_8a_state%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR maxinego_internal.connect_8a_available(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Connect no autorizado' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM maxinego_internal.connect_8a_state WHERE tenant_id=p_tenant FOR SHARE;
 IF c.enabled IS NOT TRUE THEN RAISE EXCEPTION 'Connect pausado' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('tenant_id',c.tenant_id,'mode',c.mode,'provider_connected',false,'real_sending_enabled',false,'real_messages',0,'meta_approved',false,
 'channels',jsonb_build_array('whatsapp','messenger','instagram'),'prepared_count',cardinality(c.prepared_keys),
 'conversa_pilot_available',maxinego_internal.conversa_7a_available(p_tenant),'crm_pilot_available',maxinego_internal.crm_pilot_available(p_tenant));
END
$fn$;
CREATE FUNCTION public.connect_8a_snapshot(p_tenant uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.connect_8a_snapshot(p_tenant);
$fn$;
-- SuperAdmin may record only internal preparation, never assert verification or provider approval.
CREATE FUNCTION maxinego_internal.connect_8a_admin(p_action text DEFAULT 'read',p_task text DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor_id uuid:=auth.uid(); t CONSTANT uuid:='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'; c maxinego_internal.connect_8a_state%ROWTYPE;
 desired_enabled boolean; desired_keys text[];
BEGIN
 IF actor_id IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Solo SuperAdmin' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','pause','resume','prepare','unprepare') THEN RAISE EXCEPTION 'Acción inválida' USING ERRCODE='22023'; END IF;
 IF p_action='read' THEN
  IF p_task IS NOT NULL OR p_expected IS NOT NULL THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM maxinego_internal.connect_8a_state WHERE tenant_id=t FOR SHARE;
 ELSE
  IF (p_action IN ('prepare','unprepare') AND (p_task IS NULL OR p_task NOT IN ('portfolio','business','privacy','videos','review_package'))) OR (p_action IN ('pause','resume') AND p_task IS NOT NULL) THEN RAISE EXCEPTION 'Tarea inválida' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM maxinego_internal.connect_8a_state WHERE tenant_id=t FOR UPDATE;
  IF c.tenant_id IS NULL OR c.revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'Estado modificado; actualizá' USING ERRCODE='40001'; END IF;
  desired_enabled:=c.enabled;desired_keys:=c.prepared_keys;
  IF p_action='pause' THEN desired_enabled:=false;
  ELSIF p_action='resume' THEN desired_enabled:=true;
  ELSIF c.enabled IS NOT TRUE THEN RAISE EXCEPTION 'Connect pausado' USING ERRCODE='42501';
  ELSIF p_action='prepare' AND NOT(p_task=ANY(c.prepared_keys)) THEN desired_keys:=array_append(c.prepared_keys,p_task);
  ELSIF p_action='unprepare' THEN desired_keys:=array_remove(c.prepared_keys,p_task);
  END IF;
  IF desired_enabled IS DISTINCT FROM c.enabled OR desired_keys IS DISTINCT FROM c.prepared_keys THEN
   UPDATE maxinego_internal.connect_8a_state SET enabled=desired_enabled,prepared_keys=desired_keys,revision=gen_random_uuid(),changed_at=clock_timestamp(),changed_by=actor_id WHERE tenant_id=t RETURNING * INTO c;
   INSERT INTO maxinego_internal.connect_8a_events(tenant_id,kind,task_key,recorded_at,actor) VALUES(t,p_action,p_task,c.changed_at,actor_id);
  END IF;
 END IF;
 IF c.tenant_id IS NULL THEN RAISE EXCEPTION 'Laboratorio no disponible' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('tenant_id',t,'mode',c.mode,'enabled',c.enabled,'revision',c.revision,'changed_at',c.changed_at,'prepared_keys',c.prepared_keys,'provider_connected',false,
 'real_sending_enabled',false,'real_messages',0,'meta_approved',false,'events',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.recorded_at DESC,e.id) FROM(SELECT id,kind,task_key,recorded_at FROM maxinego_internal.connect_8a_events WHERE tenant_id=t ORDER BY recorded_at DESC,id LIMIT 20)e),'[]'::jsonb));
END
$fn$;
CREATE FUNCTION public.connect_8a_admin(p_action text DEFAULT 'read',p_task text DEFAULT NULL,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT maxinego_internal.connect_8a_admin(p_action,p_task,p_expected);
$fn$;
REVOKE ALL ON FUNCTION public.connect_8a_available(uuid),maxinego_internal.connect_8a_available(uuid),public.connect_8a_snapshot(uuid),maxinego_internal.connect_8a_snapshot(uuid),public.connect_8a_admin(text,text,uuid),maxinego_internal.connect_8a_admin(text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.connect_8a_available(uuid),maxinego_internal.connect_8a_available(uuid),public.connect_8a_snapshot(uuid),maxinego_internal.connect_8a_snapshot(uuid),public.connect_8a_admin(text,text,uuid),maxinego_internal.connect_8a_admin(text,text,uuid) TO authenticated;
