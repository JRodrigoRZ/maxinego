-- M1B: private workspace registry. No legacy backfill, store, account, plan or bill.
SET LOCAL lock_timeout='4s';
CREATE TABLE maxinego_internal.modular_workspaces (
 id uuid PRIMARY KEY,
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 3 AND 100),
 mode text NOT NULL DEFAULT 'modules_only' CHECK(mode='modules_only'),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','configured','suspended')),
 pilot_only boolean NOT NULL DEFAULT true CHECK(pilot_only),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 created_by uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE maxinego_internal.modular_workspace_entitlements (
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 module text NOT NULL CHECK(module IN ('fideliza','referidos','crm','conversa','connect')),
 assigned boolean NOT NULL,
 updated_by uuid NOT NULL REFERENCES auth.users(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(workspace_id,module)
);
CREATE TABLE maxinego_internal.modular_workspace_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 action text NOT NULL CHECK(action IN ('create','assign','revoke','configure','suspend','resume')),
 module text CHECK(module IS NULL OR module IN ('fideliza','referidos','crm','conversa','connect')),
 happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX modular_workspaces_created ON maxinego_internal.modular_workspaces(created_at DESC,id);
CREATE INDEX modular_workspace_audit_recent ON maxinego_internal.modular_workspace_audit(workspace_id,id DESC);
ALTER TABLE maxinego_internal.modular_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_workspace_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_workspace_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE maxinego_internal.modular_workspaces,maxinego_internal.modular_workspace_entitlements,maxinego_internal.modular_workspace_audit FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE maxinego_internal.modular_workspace_audit_id_seq FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION maxinego_internal.modular_workspace_audit_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'Auditoría inmutable' USING ERRCODE='42501'; END $$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_workspace_audit_immutable() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER modular_workspace_audit_immutable BEFORE UPDATE OR DELETE ON maxinego_internal.modular_workspace_audit FOR EACH ROW EXECUTE FUNCTION maxinego_internal.modular_workspace_audit_immutable();

-- M1B has no storefront at all; M1C may later introduce a guarded inactive technical anchor.
-- The shared advisory lock prevents same-UUID races with store creation in either direction.
CREATE FUNCTION maxinego_internal.modular_workspace_no_store() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.id::text,10102));
 IF EXISTS(SELECT 1 FROM maxinego_internal.modular_workspaces w WHERE w.id=NEW.id)
 THEN RAISE EXCEPTION 'Un espacio solo módulos no tiene escaparate' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_workspace_no_store() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER modular_workspace_no_store BEFORE INSERT OR UPDATE OF id ON public.stores FOR EACH ROW EXECUTE FUNCTION maxinego_internal.modular_workspace_no_store();

CREATE FUNCTION maxinego_internal.modular_workspace_view(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',w.id,'name',w.display_name,'mode',w.mode,'status',w.status,'pilot_only',w.pilot_only,'revision',w.revision,
  'created_at',w.created_at,'has_store',false,'operational',false,'billable',false,
  'assigned',coalesce((SELECT jsonb_agg(e.module ORDER BY e.module) FROM maxinego_internal.modular_workspace_entitlements e WHERE e.workspace_id=w.id AND e.assigned),'[]'::jsonb),
  'clientes_included',EXISTS(SELECT 1 FROM maxinego_internal.modular_workspace_entitlements e WHERE e.workspace_id=w.id AND e.assigned AND e.module IN('fideliza','crm')))
 FROM maxinego_internal.modular_workspaces w WHERE w.id=wid;
$$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_workspace_view(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION maxinego_internal.modular_workspace_admin(wid uuid,op text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='4s' AS $$
DECLARE actor uuid:=auth.uid(); sid uuid; w maxinego_internal.modular_workspaces%rowtype; term text; page_i integer; nm text; module_key text; chosen boolean; expected uuid; audit_op text;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR
 NOT coalesce(auth.jwt()->>'session_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
 THEN RAISE EXCEPTION 'Solo SuperAdmin con doble factor' USING ERRCODE='42501'; END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.users u JOIN auth.sessions s ON s.user_id=u.id WHERE u.id=actor AND s.id=sid AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now()) AND (s.not_after IS NULL OR s.not_after>now()))
 OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=actor AND f.factor_type::text='totp' AND f.status::text='verified')
 THEN RAISE EXCEPTION 'Sesión administrativa no verificada' USING ERRCODE='42501'; END IF;
 IF op IS NULL OR jsonb_typeof(payload) IS DISTINCT FROM 'object' OR octet_length(payload::text)>3000 THEN RAISE EXCEPTION 'Solicitud inválida' USING ERRCODE='22023'; END IF;
 IF op='list' THEN
  IF wid IS NOT NULL THEN RAISE EXCEPTION 'Identificador inesperado' USING ERRCODE='22023'; END IF;
  page_i:=coalesce((payload->>'page')::integer,0);term:=btrim(coalesce(payload->>'query',''));
  IF page_i NOT BETWEEN 0 AND 1000 OR length(term)>100 THEN RAISE EXCEPTION 'Página o búsqueda inválida' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('total',(SELECT count(*) FROM maxinego_internal.modular_workspaces x WHERE strpos(lower(x.display_name),lower(term))>0 OR term=''),
  'items',coalesce((SELECT jsonb_agg(q.v ORDER BY q.created_at DESC,q.id) FROM (SELECT x.created_at,x.id,maxinego_internal.modular_workspace_view(x.id) v FROM maxinego_internal.modular_workspaces x WHERE strpos(lower(x.display_name),lower(term))>0 OR term='' ORDER BY x.created_at DESC,x.id LIMIT 20 OFFSET 20*page_i) q),'[]'::jsonb));
 END IF;
 IF wid IS NULL THEN RAISE EXCEPTION 'Espacio requerido' USING ERRCODE='22023'; END IF;
 IF op='create' THEN
  nm:=btrim(coalesce(payload->>'name',''));
  IF payload->>'confirmation' IS DISTINCT FROM 'M1B-PILOTO-PRIVADO' OR payload->'pilot_only' IS DISTINCT FROM 'true'::jsonb OR
    length(nm) NOT BETWEEN 14 AND 100 OR lower(nm) NOT LIKE 'piloto m1b %' THEN RAISE EXCEPTION 'Solo espacio ficticio M1B sin datos personales' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(wid::text,10102));
  IF EXISTS(SELECT 1 FROM public.stores s WHERE s.id=wid) THEN RAISE EXCEPTION 'No convertir comercio existente' USING ERRCODE='42501'; END IF;
  INSERT INTO maxinego_internal.modular_workspaces(id,display_name,created_by) VALUES(wid,nm,actor) ON CONFLICT(id) DO NOTHING;
  IF FOUND THEN INSERT INTO maxinego_internal.modular_workspace_audit(workspace_id,actor_id,action) VALUES(wid,actor,'create');
  ELSIF NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_workspaces x WHERE x.id=wid AND x.display_name=nm AND x.created_by=actor) THEN RAISE EXCEPTION 'Identificador ocupado' USING ERRCODE='23505'; END IF;
  RETURN maxinego_internal.modular_workspace_view(wid);
 END IF;
 SELECT * INTO w FROM maxinego_internal.modular_workspaces x WHERE x.id=wid FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.stores s WHERE s.id=wid) THEN RAISE EXCEPTION 'Espacio no elegible' USING ERRCODE='42501'; END IF;
 IF op='read' THEN RETURN maxinego_internal.modular_workspace_view(wid); END IF;
 IF op='audit' THEN
  RETURN jsonb_build_object('events',coalesce((SELECT jsonb_agg(q ORDER BY (q->>'id')::bigint DESC) FROM (SELECT jsonb_build_object('id',a.id::text,'action',a.action,'module',a.module,'at',a.happened_at) q FROM maxinego_internal.modular_workspace_audit a WHERE a.workspace_id=wid ORDER BY a.id DESC LIMIT 30) e),'[]'::jsonb));
 END IF;
 expected:=(payload->>'revision')::uuid;
 IF expected IS DISTINCT FROM w.revision OR payload->>'confirmation' IS DISTINCT FROM 'M1B-SIN-ACTIVACION' THEN RAISE EXCEPTION 'Confirmá la versión actual, sin actividad real' USING ERRCODE='40001'; END IF;
 IF op='assign' THEN
  module_key:=payload->>'module'; chosen:=(payload->>'assigned')::boolean;
  IF w.status='suspended' OR module_key IS NULL OR module_key NOT IN ('fideliza','referidos','crm','conversa','connect') OR jsonb_typeof(payload->'assigned') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Derecho no elegible' USING ERRCODE='42501'; END IF;
  INSERT INTO maxinego_internal.modular_workspace_entitlements(workspace_id,module,assigned,updated_by) VALUES(wid,module_key,chosen,actor)
    ON CONFLICT(workspace_id,module) DO UPDATE SET assigned=excluded.assigned,updated_by=actor,updated_at=clock_timestamp();
  audit_op:=CASE WHEN chosen THEN 'assign' ELSE 'revoke' END;
 ELSIF op='configure' AND w.status='draft' THEN
  IF NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_workspace_entitlements e WHERE e.workspace_id=wid AND e.assigned) THEN RAISE EXCEPTION 'Seleccioná al menos un módulo' USING ERRCODE='22023'; END IF;
  UPDATE maxinego_internal.modular_workspaces SET status='configured' WHERE id=wid;audit_op:='configure';
 ELSIF op='suspend' AND w.status<>'suspended' THEN
  UPDATE maxinego_internal.modular_workspaces SET status='suspended' WHERE id=wid;audit_op:='suspend';
 ELSIF op='resume' AND w.status='suspended' THEN
  UPDATE maxinego_internal.modular_workspaces SET status='draft' WHERE id=wid;audit_op:='resume';
 ELSE RAISE EXCEPTION 'Operación no autorizada' USING ERRCODE='42501'; END IF;
 -- Changing rights on a previously configured draft requires explicit re-review.
 UPDATE maxinego_internal.modular_workspaces SET revision=gen_random_uuid(),updated_at=clock_timestamp(),status=CASE WHEN op='assign' AND status='configured' THEN 'draft' ELSE status END WHERE id=wid;
 INSERT INTO maxinego_internal.modular_workspace_audit(workspace_id,actor_id,action,module) VALUES(wid,actor,audit_op,module_key);
 RETURN maxinego_internal.modular_workspace_view(wid);
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_workspace_admin(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.modular_workspace_admin(uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.modular_workspace_admin(p_workspace uuid,p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT maxinego_internal.modular_workspace_admin(p_workspace,p_action,p_payload)$$;
REVOKE ALL ON FUNCTION public.modular_workspace_admin(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.modular_workspace_admin(uuid,text,jsonb) TO authenticated;
