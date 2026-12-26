-- M1C: independent pilot account, no storefront or operational data changes.
SET LOCAL lock_timeout='4s';
CREATE TABLE maxinego_internal.modular_workspace_members (
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
 active boolean NOT NULL DEFAULT true,
 linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 linked_by uuid NOT NULL REFERENCES auth.users(id),
 revoked_at timestamptz,
 revoked_by uuid REFERENCES auth.users(id),
 CHECK (active = (revoked_at IS NULL)),
 CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX modular_workspace_single_active_member ON maxinego_internal.modular_workspace_members(workspace_id) WHERE active;
ALTER TABLE maxinego_internal.modular_workspace_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.modular_workspace_members FROM PUBLIC,anon,authenticated,service_role;
-- A pilot may not be reassigned to a commercial or clinical account; runtime re-checks
-- authoritative memberships and app metadata, never accepts browser-supplied identity.
CREATE FUNCTION maxinego_internal.modular_pilot_identity(uid uuid,wid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=uid AND NOT u.is_anonymous
 AND u.email_confirmed_at IS NOT NULL AND (u.banned_until IS NULL OR u.banned_until<=now())
 AND u.email ~ '^m1c-[0-9a-f]{32}@example[.]invalid$'
 AND u.raw_app_meta_data->>'mx_modular_pilot_workspace'=wid::text)
 AND NOT EXISTS(SELECT 1 FROM public.store_users WHERE user_id=uid)
 AND NOT EXISTS(SELECT 1 FROM salud_private.members WHERE user_id=uid)
 AND NOT EXISTS(SELECT 1 FROM salud_real_private.staff WHERE user_id=uid);
$$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_pilot_identity(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION maxinego_internal.modular_workspace_access_admin(wid uuid,op text,uid uuid,rev uuid,confirm text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='4s' AS $$
DECLARE w maxinego_internal.modular_workspaces%rowtype; actor uuid:=auth.uid(); member_count int;
BEGIN
 -- Reuse the exact verified AAL2/SuperAdmin/valid session gate from M1B.
 PERFORM maxinego_internal.modular_workspace_admin(wid,'read','{}'::jsonb);
 SELECT * INTO w FROM maxinego_internal.modular_workspaces WHERE id=wid FOR UPDATE;
 IF op='status' THEN
 RETURN jsonb_build_object('linked',EXISTS(SELECT 1 FROM maxinego_internal.modular_workspace_members m WHERE m.workspace_id=wid AND m.active),
 'history_count',(SELECT count(*) FROM maxinego_internal.modular_workspace_members m WHERE m.workspace_id=wid));
 END IF;
 IF confirm IS DISTINCT FROM 'M1C-PILOTO-SIN-TIENDA' OR rev IS DISTINCT FROM w.revision THEN RAISE EXCEPTION 'Confirmá la revisión vigente' USING ERRCODE='40001'; END IF;
 SELECT count(*) INTO member_count FROM maxinego_internal.modular_workspace_members m WHERE m.workspace_id=wid AND m.active;
 IF op IN('preflight','bind') THEN
  IF w.status<>'configured' OR NOT w.pilot_only OR member_count<>0 OR NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_workspace_entitlements e WHERE e.workspace_id=wid AND e.assigned)
  THEN RAISE EXCEPTION 'Espacio no elegible o cuenta ya vinculada' USING ERRCODE='42501'; END IF;
  IF op='preflight' THEN RETURN jsonb_build_object('eligible',true); END IF;
  IF uid IS NULL OR uid=actor OR maxinego_internal.modular_pilot_identity(uid,wid) IS NOT TRUE THEN RAISE EXCEPTION 'Cuenta de prueba no elegible' USING ERRCODE='42501'; END IF;
  INSERT INTO maxinego_internal.modular_workspace_members(workspace_id,user_id,linked_by) VALUES(wid,uid,actor);
 ELSIF op='revoke' AND member_count=1 THEN
  UPDATE maxinego_internal.modular_workspace_members SET active=false,revoked_at=clock_timestamp(),revoked_by=actor WHERE workspace_id=wid AND active;
 ELSE RAISE EXCEPTION 'Operación no autorizada' USING ERRCODE='42501'; END IF;
 -- Changes to members invalidate any stale admin configuration actions.
 UPDATE maxinego_internal.modular_workspaces SET revision=gen_random_uuid(),updated_at=clock_timestamp() WHERE id=wid;
 RETURN jsonb_build_object('linked',op='bind');
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_workspace_access_admin(uuid,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.modular_workspace_access_admin(uuid,text,uuid,uuid,text) TO authenticated;
CREATE FUNCTION public.modular_workspace_access_admin(p_workspace uuid,p_action text,p_user uuid DEFAULT NULL,p_revision uuid DEFAULT NULL,p_confirmation text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT maxinego_internal.modular_workspace_access_admin(p_workspace,p_action,p_user,p_revision,p_confirmation)$$;
REVOKE ALL ON FUNCTION public.modular_workspace_access_admin(uuid,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.modular_workspace_access_admin(uuid,text,uuid,uuid,text) TO authenticated;
CREATE FUNCTION maxinego_internal.modular_my_workspace() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); sid uuid; result jsonb;
BEGIN
 IF actor IS NULL OR NOT coalesce(auth.jwt()->>'aal' IN('aal1','aal2'),false) OR NOT coalesce(auth.jwt()->>'session_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
 THEN RETURN NULL; END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.user_id=actor AND s.id=sid AND (s.not_after IS NULL OR s.not_after>now())) THEN RETURN NULL; END IF;
 SELECT maxinego_internal.modular_workspace_view(w.id) INTO result
 FROM maxinego_internal.modular_workspace_members m JOIN maxinego_internal.modular_workspaces w ON w.id=m.workspace_id
 WHERE m.user_id=actor AND m.active AND w.status='configured' AND w.pilot_only
 AND maxinego_internal.modular_pilot_identity(actor,w.id)
 AND NOT EXISTS(SELECT 1 FROM public.stores s WHERE s.id=w.id)
 AND EXISTS(SELECT 1 FROM maxinego_internal.modular_workspace_entitlements e WHERE e.workspace_id=w.id AND e.assigned);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_my_workspace() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.modular_my_workspace() TO authenticated;
CREATE FUNCTION public.modular_my_workspace() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT maxinego_internal.modular_my_workspace()$$;
REVOKE ALL ON FUNCTION public.modular_my_workspace() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.modular_my_workspace() TO authenticated;
