-- M1D: isolated fictitious Clientes/Fideliza ledger, no stores anchor or real events.
SET LOCAL lock_timeout='4s';
CREATE TABLE maxinego_internal.modular_fideliza_programs(
 workspace_id uuid PRIMARY KEY REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 goal int NOT NULL CHECK(goal BETWEEN 2 AND 10),
 reward text NOT NULL CHECK(reward IN('producto_demo','descuento_demo','visita_demo')),
 enabled boolean NOT NULL,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_by uuid NOT NULL REFERENCES auth.users(id)
);
CREATE TABLE maxinego_internal.modular_customer_profiles(
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_workspaces(id) ON DELETE RESTRICT,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 alias_no int NOT NULL CHECK(alias_no BETWEEN 1 AND 200),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_by uuid NOT NULL REFERENCES auth.users(id),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,alias_no)
);
CREATE TABLE maxinego_internal.modular_fideliza_cards(
 workspace_id uuid NOT NULL REFERENCES maxinego_internal.modular_fideliza_programs(workspace_id) ON DELETE RESTRICT,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 profile_id uuid NOT NULL,
 goal int NOT NULL CHECK(goal BETWEEN 2 AND 10),
 reward text NOT NULL CHECK(reward IN('producto_demo','descuento_demo','visita_demo')),
 token_hash text UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 consent_version text NOT NULL CHECK(consent_version='M1D-SIMULADO-1'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_by uuid NOT NULL REFERENCES auth.users(id),
 revoked_at timestamptz,
 revoked_by uuid REFERENCES auth.users(id),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,profile_id),
 FOREIGN KEY(workspace_id,profile_id) REFERENCES maxinego_internal.modular_customer_profiles(workspace_id,id) ON DELETE RESTRICT,
 CHECK((token_hash IS NULL)=(revoked_at IS NOT NULL)),
 CHECK((revoked_at IS NULL)=(revoked_by IS NULL))
);
CREATE TABLE maxinego_internal.modular_fideliza_sources(
 workspace_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 card_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('venta_demo','servicio_demo')),
 reference text NOT NULL CHECK(reference ~ '^LAB-M1D-[0-9]{6}$'),
 verified boolean NOT NULL DEFAULT false,
 cancelled boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 verified_by uuid REFERENCES auth.users(id),
 verified_at timestamptz,
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,kind,reference), UNIQUE(workspace_id,id,card_id),
 FOREIGN KEY(workspace_id,card_id) REFERENCES maxinego_internal.modular_fideliza_cards(workspace_id,id) ON DELETE RESTRICT,
 CHECK(verified=(verified_at IS NOT NULL)),CHECK((verified_at IS NULL)=(verified_by IS NULL))
);
CREATE TABLE maxinego_internal.modular_fideliza_movements(
 workspace_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 card_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('stamp','redeem','reverse')),
 delta int NOT NULL,
 source_id uuid,
 reversed_id uuid,
 actor_id uuid NOT NULL REFERENCES auth.users(id),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,operation_id), UNIQUE(workspace_id,source_id), UNIQUE(workspace_id,reversed_id),
 UNIQUE(workspace_id,id,card_id),
 FOREIGN KEY(workspace_id,card_id) REFERENCES maxinego_internal.modular_fideliza_cards(workspace_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,source_id,card_id) REFERENCES maxinego_internal.modular_fideliza_sources(workspace_id,id,card_id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,reversed_id,card_id) REFERENCES maxinego_internal.modular_fideliza_movements(workspace_id,id,card_id) ON DELETE RESTRICT,
 CHECK((kind='stamp' AND delta=1 AND source_id IS NOT NULL AND reversed_id IS NULL)
 OR (kind='redeem' AND delta BETWEEN -10 AND -2 AND source_id IS NULL AND reversed_id IS NULL)
 OR (kind='reverse' AND (delta=-1 OR delta BETWEEN 2 AND 10) AND source_id IS NULL AND reversed_id IS NOT NULL))
);
CREATE INDEX modular_fideliza_movements_card ON maxinego_internal.modular_fideliza_movements(workspace_id,card_id,occurred_at DESC);
CREATE INDEX modular_fideliza_sources_card ON maxinego_internal.modular_fideliza_sources(workspace_id,card_id,created_at DESC);
ALTER TABLE maxinego_internal.modular_fideliza_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_fideliza_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_fideliza_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.modular_fideliza_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.modular_fideliza_programs,maxinego_internal.modular_customer_profiles,maxinego_internal.modular_fideliza_cards,maxinego_internal.modular_fideliza_sources,maxinego_internal.modular_fideliza_movements FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER modular_fideliza_ledger_immutable BEFORE UPDATE OR DELETE ON maxinego_internal.modular_fideliza_movements FOR EACH ROW EXECUTE FUNCTION maxinego_internal.modular_workspace_audit_immutable();

CREATE FUNCTION maxinego_internal.modular_fideliza_m1d(p_workspace uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='4s' AS $$
DECLARE actor uuid:=auth.uid(); wid uuid; w jsonb; program maxinego_internal.modular_fideliza_programs%rowtype;
 card maxinego_internal.modular_fideliza_cards%rowtype; source maxinego_internal.modular_fideliza_sources%rowtype;
 prior maxinego_internal.modular_fideliza_movements%rowtype; original maxinego_internal.modular_fideliza_movements%rowtype;
 op_id uuid; token text; balance bigint; next_delta int; src_id uuid; reverse_id uuid; profile uuid; next_alias int; permitted_fid boolean; permitted_client boolean;
BEGIN
 IF actor IS NULL OR p_action IS NULL OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>3000 THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
 IF p_workspace IS NULL THEN w:=maxinego_internal.modular_my_workspace();
 ELSE w:=maxinego_internal.modular_workspace_admin(p_workspace,'read','{}'::jsonb); END IF;
 IF w IS NULL THEN RAISE EXCEPTION 'M1D_DENIED' USING ERRCODE='42501'; END IF;
 wid:=(w->>'id')::uuid;
 -- Serialize against entitlement edits, account revocation and all other writes.
 PERFORM 1 FROM maxinego_internal.modular_workspaces WHERE id=wid FOR UPDATE;
 IF p_workspace IS NULL THEN w:=maxinego_internal.modular_my_workspace();
 ELSE w:=maxinego_internal.modular_workspace_admin(p_workspace,'read','{}'::jsonb); END IF;
 IF w IS NULL OR w->>'id' IS DISTINCT FROM wid::text OR w->>'status' IS DISTINCT FROM 'configured' OR w->'pilot_only' IS DISTINCT FROM 'true'::jsonb
 THEN RAISE EXCEPTION 'M1D_DENIED' USING ERRCODE='42501'; END IF;
 permitted_fid:=coalesce(w->'assigned' ? 'fideliza',false);
 permitted_client:=permitted_fid OR coalesce(w->'assigned' ? 'crm',false);
 IF NOT permitted_client OR (NOT permitted_fid AND p_action NOT IN('read','customer')) THEN RAISE EXCEPTION 'M1D_DENIED' USING ERRCODE='42501'; END IF;
 IF p_action NOT IN('read','customer','configure','issue','revoke','rotate','register_source','verify_source','cancel_source','stamp','redeem','reverse','lookup') THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
 IF p_action<>'read' AND p_input->>'confirmation' IS DISTINCT FROM 'M1D-DATOS-FICTICIOS' THEN RAISE EXCEPTION 'M1D_CONFIRM' USING ERRCODE='22023'; END IF;
 IF p_action='customer' THEN
  IF (p_input - ARRAY['profile_id','confirmation'])<>'{}'::jsonb THEN RAISE EXCEPTION 'M1D_NO_PERSONAL_DATA' USING ERRCODE='22023'; END IF;
  profile:=(p_input->>'profile_id')::uuid;
  IF profile IS NULL THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_customer_profiles p WHERE p.workspace_id=wid AND p.id=profile) THEN
   SELECT coalesce(max(alias_no),0)+1 INTO next_alias FROM maxinego_internal.modular_customer_profiles WHERE workspace_id=wid;
   IF next_alias>200 THEN RAISE EXCEPTION 'M1D_PILOT_LIMIT' USING ERRCODE='22023'; END IF;
   INSERT INTO maxinego_internal.modular_customer_profiles(workspace_id,id,alias_no,created_by) VALUES(wid,profile,next_alias,actor);
  END IF;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action='read' THEN RETURN jsonb_build_object('workspace_id',wid,'simulation',true,'fideliza',permitted_fid,
 'program',CASE WHEN permitted_fid THEN (SELECT jsonb_build_object('goal',p.goal,'reward',p.reward,'enabled',p.enabled,'revision',p.revision) FROM maxinego_internal.modular_fideliza_programs p WHERE p.workspace_id=wid) ELSE NULL END,
 'customers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'alias',p.alias_no) ORDER BY p.alias_no) FROM maxinego_internal.modular_customer_profiles p WHERE p.workspace_id=wid),'[]'::jsonb),
 'cards',CASE WHEN permitted_fid THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'profile_id',c.profile_id,'goal',c.goal,'reward',c.reward,'revoked',c.revoked_at IS NOT NULL,'balance',coalesce((SELECT sum(m.delta) FROM maxinego_internal.modular_fideliza_movements m WHERE m.workspace_id=wid AND m.card_id=c.id),0)) ORDER BY c.created_at) FROM maxinego_internal.modular_fideliza_cards c WHERE c.workspace_id=wid),'[]'::jsonb) ELSE '[]'::jsonb END,
 'sources',CASE WHEN permitted_fid THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'card_id',s.card_id,'reference',s.reference,'kind',s.kind,'verified',s.verified,'cancelled',s.cancelled,'used',EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_movements m WHERE m.workspace_id=wid AND m.source_id=s.id),'reversed',EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_movements m JOIN maxinego_internal.modular_fideliza_movements r ON r.workspace_id=m.workspace_id AND r.reversed_id=m.id WHERE m.workspace_id=wid AND m.source_id=s.id)) ORDER BY s.created_at DESC) FROM (SELECT * FROM maxinego_internal.modular_fideliza_sources WHERE workspace_id=wid ORDER BY created_at DESC LIMIT 200) s),'[]'::jsonb) ELSE '[]'::jsonb END,
 'movements',CASE WHEN permitted_fid THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'card_id',m.card_id,'kind',m.kind,'delta',m.delta,'source_id',m.source_id,'reversed',EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_movements r WHERE r.workspace_id=wid AND r.reversed_id=m.id),'at',m.occurred_at) ORDER BY m.occurred_at DESC) FROM (SELECT * FROM maxinego_internal.modular_fideliza_movements WHERE workspace_id=wid ORDER BY occurred_at DESC LIMIT 200) m),'[]'::jsonb) ELSE '[]'::jsonb END);
 END IF;
 SELECT * INTO program FROM maxinego_internal.modular_fideliza_programs WHERE workspace_id=wid FOR UPDATE;
 IF p_action='configure' THEN
  IF (p_input - ARRAY['goal','reward','enabled','revision','confirmation'])<>'{}'::jsonb OR jsonb_typeof(p_input->'goal') IS DISTINCT FROM 'number' OR (p_input->>'goal') !~ '^(2|3|4|5|6|7|8|9|10)$' OR (p_input->>'reward') NOT IN ('producto_demo','descuento_demo','visita_demo') OR jsonb_typeof(p_input->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
  IF program.workspace_id IS NULL THEN
   IF p_input->>'revision' IS NOT NULL THEN RAISE EXCEPTION 'M1D_STALE' USING ERRCODE='40001'; END IF;
   INSERT INTO maxinego_internal.modular_fideliza_programs(workspace_id,goal,reward,enabled,updated_by) VALUES(wid,(p_input->>'goal')::int,p_input->>'reward',(p_input->>'enabled')::boolean,actor);
  ELSE
   IF p_input->>'revision' IS DISTINCT FROM program.revision::text THEN RAISE EXCEPTION 'M1D_STALE' USING ERRCODE='40001'; END IF;
   UPDATE maxinego_internal.modular_fideliza_programs SET goal=(p_input->>'goal')::int,reward=p_input->>'reward',enabled=(p_input->>'enabled')::boolean,revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor WHERE workspace_id=wid;
  END IF;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF program.workspace_id IS NULL OR (NOT program.enabled AND p_action<>'revoke') THEN RAISE EXCEPTION 'M1D_PAUSED' USING ERRCODE='42501'; END IF;
 IF p_action='issue' THEN
  profile:=(p_input->>'profile_id')::uuid;
  IF (p_input - ARRAY['profile_id','consent','confirmation'])<>'{}'::jsonb OR p_input->'consent' IS DISTINCT FROM 'true'::jsonb OR NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_customer_profiles p WHERE p.workspace_id=wid AND p.id=profile)
  OR EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_cards c WHERE c.workspace_id=wid AND c.profile_id=profile) THEN RAISE EXCEPTION 'M1D_ISSUE' USING ERRCODE='22023'; END IF;
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  INSERT INTO maxinego_internal.modular_fideliza_cards(workspace_id,profile_id,goal,reward,token_hash,consent_version,created_by) VALUES(wid,profile,program.goal,program.reward,encode(sha256(convert_to(token,'UTF8')),'hex'),'M1D-SIMULADO-1',actor) RETURNING * INTO card;
  RETURN jsonb_build_object('ok',true,'card_id',card.id,'qr','MXF-M1D:'||token);
 END IF;
 IF p_action IN('rotate','revoke') THEN
  IF (p_input - ARRAY['card_id','confirmation'])<>'{}'::jsonb THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
  SELECT * INTO card FROM maxinego_internal.modular_fideliza_cards WHERE workspace_id=wid AND id=(p_input->>'card_id')::uuid AND revoked_at IS NULL FOR UPDATE;
  IF card.id IS NULL THEN RAISE EXCEPTION 'M1D_CARD' USING ERRCODE='42501'; END IF;
  IF p_action='revoke' THEN UPDATE maxinego_internal.modular_fideliza_cards SET token_hash=NULL,revoked_at=clock_timestamp(),revoked_by=actor WHERE workspace_id=wid AND id=card.id;RETURN jsonb_build_object('ok',true); END IF;
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  UPDATE maxinego_internal.modular_fideliza_cards SET token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') WHERE workspace_id=wid AND id=card.id;
  RETURN jsonb_build_object('ok',true,'card_id',card.id,'qr','MXF-M1D:'||token);
 END IF;
 -- Operations require the current, scoped QR, not a caller-supplied card identifier.
 IF p_input->>'qr' IS NULL OR (p_input->>'qr') !~ '^MXF-M1D:[0-9a-f]{64}$' THEN RAISE EXCEPTION 'M1D_QR' USING ERRCODE='22023'; END IF;
 SELECT * INTO card FROM maxinego_internal.modular_fideliza_cards WHERE workspace_id=wid AND revoked_at IS NULL AND token_hash=encode(sha256(convert_to(substr(p_input->>'qr',9),'UTF8')),'hex') FOR UPDATE;
 IF card.id IS NULL THEN RAISE EXCEPTION 'M1D_QR' USING ERRCODE='42501'; END IF;
 IF p_action='lookup' THEN
  IF (p_input - ARRAY['qr','confirmation'])<>'{}'::jsonb THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('ok',true,'card_id',card.id);
 END IF;
 IF p_action='register_source' THEN
  IF (p_input - ARRAY['qr','kind','reference','confirmation'])<>'{}'::jsonb OR p_input->>'kind' NOT IN ('venta_demo','servicio_demo') OR p_input->>'reference' IS NULL OR p_input->>'reference' !~ '^LAB-M1D-[0-9]{6}$' THEN RAISE EXCEPTION 'M1D_SOURCE' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM maxinego_internal.modular_fideliza_sources WHERE workspace_id=wid)>=2000 THEN RAISE EXCEPTION 'M1D_PILOT_LIMIT' USING ERRCODE='22023'; END IF;
  INSERT INTO maxinego_internal.modular_fideliza_sources(workspace_id,card_id,kind,reference,created_by) VALUES(wid,card.id,p_input->>'kind',p_input->>'reference',actor);
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action IN('verify_source','cancel_source','stamp') THEN
  IF (p_input - CASE WHEN p_action='verify_source' THEN ARRAY['qr','source_id','verified_demo','confirmation'] WHEN p_action='cancel_source' THEN ARRAY['qr','source_id','confirmation'] ELSE ARRAY['qr','source_id','operation_id','identity_checked','confirmation'] END)<>'{}'::jsonb THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
  src_id:=(p_input->>'source_id')::uuid;
  SELECT * INTO source FROM maxinego_internal.modular_fideliza_sources WHERE workspace_id=wid AND card_id=card.id AND id=src_id FOR UPDATE;
  IF source.id IS NULL OR source.cancelled THEN RAISE EXCEPTION 'M1D_SOURCE' USING ERRCODE='42501'; END IF;
  IF p_action='verify_source' THEN
   IF p_input->'verified_demo' IS DISTINCT FROM 'true'::jsonb OR source.verified THEN RAISE EXCEPTION 'M1D_CONFIRM' USING ERRCODE='22023'; END IF;
   UPDATE maxinego_internal.modular_fideliza_sources SET verified=true,verified_at=clock_timestamp(),verified_by=actor WHERE workspace_id=wid AND id=source.id;
   RETURN jsonb_build_object('ok',true);
  ELSIF p_action='cancel_source' THEN
   IF EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_movements m WHERE m.workspace_id=wid AND m.source_id=source.id AND NOT EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_movements r WHERE r.workspace_id=wid AND r.reversed_id=m.id))
   THEN RAISE EXCEPTION 'M1D_REVERSE_FIRST' USING ERRCODE='22023'; END IF;
   UPDATE maxinego_internal.modular_fideliza_sources SET cancelled=true WHERE workspace_id=wid AND id=source.id;RETURN jsonb_build_object('ok',true);
  END IF;
  IF NOT source.verified THEN RAISE EXCEPTION 'M1D_UNVERIFIED' USING ERRCODE='22023'; END IF;
 END IF;
 IF p_action='redeem' AND (p_input - ARRAY['qr','operation_id','identity_checked','confirmation'])<>'{}'::jsonb OR p_action='reverse' AND (p_input - ARRAY['qr','operation_id','movement_id','identity_checked','confirmation'])<>'{}'::jsonb THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
 IF p_action NOT IN('stamp','redeem','reverse') OR p_input->'identity_checked' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'M1D_CONFIRM' USING ERRCODE='22023'; END IF;
 op_id:=(p_input->>'operation_id')::uuid;IF op_id IS NULL THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF;
 IF p_action='reverse' THEN reverse_id:=(p_input->>'movement_id')::uuid;IF reverse_id IS NULL THEN RAISE EXCEPTION 'M1D_INVALID' USING ERRCODE='22023'; END IF; END IF;
 SELECT * INTO prior FROM maxinego_internal.modular_fideliza_movements WHERE workspace_id=wid AND operation_id=op_id;
 IF prior.id IS NOT NULL THEN
  IF prior.card_id IS DISTINCT FROM card.id OR prior.kind IS DISTINCT FROM p_action OR prior.source_id IS DISTINCT FROM src_id OR prior.reversed_id IS DISTINCT FROM reverse_id THEN RAISE EXCEPTION 'M1D_REPLAY_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('ok',true,'replayed',true);
 END IF;
 IF (SELECT count(*) FROM maxinego_internal.modular_fideliza_movements WHERE workspace_id=wid)>=5000 THEN RAISE EXCEPTION 'M1D_PILOT_LIMIT' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(delta),0) INTO balance FROM maxinego_internal.modular_fideliza_movements WHERE workspace_id=wid AND card_id=card.id;
 IF p_action='stamp' THEN
  IF EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_movements WHERE workspace_id=wid AND source_id=src_id) THEN RAISE EXCEPTION 'M1D_DUPLICATE' USING ERRCODE='23505'; END IF;next_delta:=1;
 ELSIF p_action='redeem' THEN next_delta:=-card.goal;
 ELSE
  SELECT * INTO original FROM maxinego_internal.modular_fideliza_movements WHERE workspace_id=wid AND card_id=card.id AND id=reverse_id AND kind IN('stamp','redeem');
  IF original.id IS NULL OR EXISTS(SELECT 1 FROM maxinego_internal.modular_fideliza_movements WHERE workspace_id=wid AND reversed_id=reverse_id) THEN RAISE EXCEPTION 'M1D_REVERSE' USING ERRCODE='22023'; END IF;next_delta:=-original.delta;
 END IF;
 IF balance+next_delta<0 THEN RAISE EXCEPTION 'M1D_BALANCE' USING ERRCODE='22023'; END IF;
 INSERT INTO maxinego_internal.modular_fideliza_movements(workspace_id,card_id,operation_id,kind,delta,source_id,reversed_id,actor_id) VALUES(wid,card.id,op_id,p_action,next_delta,src_id,reverse_id,actor);
 RETURN jsonb_build_object('ok',true,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.modular_fideliza_m1d(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.modular_fideliza_m1d(uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.modular_fideliza_m1d(p_workspace uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT maxinego_internal.modular_fideliza_m1d(p_workspace,p_action,p_input)$$;
REVOKE ALL ON FUNCTION public.modular_fideliza_m1d(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.modular_fideliza_m1d(uuid,text,jsonb) TO authenticated;
