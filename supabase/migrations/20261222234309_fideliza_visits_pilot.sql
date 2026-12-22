-- Fideliza 2B: libro mayor manual, solo referencias ficticias LAB- y tarjeta QR vigente.
-- Sin backfill, sin cambios en 2A, pedidos o agenda. Sin acceso público.
SET LOCAL lock_timeout='3s';

CREATE TABLE maxinego_internal.fideliza_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES maxinego_internal.fideliza_programs(tenant_id) ON DELETE CASCADE
    CHECK (tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
  card_id uuid NOT NULL REFERENCES maxinego_internal.fideliza_cards(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('stamp','redeem')),
  delta integer NOT NULL,
  reference text,
  actor_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tenant_id,operation_id),
  CHECK ((kind='stamp' AND delta=1 AND reference IS NOT NULL AND reference ~ '^LAB-[A-Z0-9][A-Z0-9_-]{0,55}$')
    OR (kind='redeem' AND delta BETWEEN -10 AND -2 AND reference IS NULL))
);
CREATE UNIQUE INDEX fideliza_stamp_reference_unique ON maxinego_internal.fideliza_movements(tenant_id,reference) WHERE kind='stamp';
CREATE INDEX fideliza_movements_card_idx ON maxinego_internal.fideliza_movements(card_id,id DESC);
CREATE INDEX fideliza_movements_tenant_idx ON maxinego_internal.fideliza_movements(tenant_id,id DESC);
ALTER TABLE maxinego_internal.fideliza_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.fideliza_movements FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE maxinego_internal.fideliza_movements_id_seq FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.fideliza_visit_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $fn$
DECLARE
 actor uuid := auth.uid();
 program maxinego_internal.fideliza_programs%ROWTYPE;
 card maxinego_internal.fideliza_cards%ROWTYPE;
 prior maxinego_internal.fideliza_movements%ROWTYPE;
 raw_token text;
 ref text;
 request_id uuid;
 balance bigint;
 last_id bigint;
 movement_delta integer;
 replayed boolean := false;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
   OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
   RAISE EXCEPTION 'FID_FORBIDDEN' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_action IS NULL OR
   p_action NOT IN ('read','lookup','stamp','redeem') THEN
   RAISE EXCEPTION 'FID_INVALID' USING ERRCODE='22023';
 END IF;

 IF p_action='read' THEN
   RETURN jsonb_build_object(
     'enabled',coalesce((SELECT enabled FROM maxinego_internal.fideliza_programs WHERE tenant_id=p_tenant),false),
     'issued_stamps',(SELECT count(*) FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant AND kind='stamp'),
     'redeemed',(SELECT count(*) FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant AND kind='redeem'),
     'available',coalesce((SELECT sum(coalesce(b.balance,0)/c.goal) FROM maxinego_internal.fideliza_cards c
       LEFT JOIN LATERAL (SELECT sum(delta) AS balance FROM maxinego_internal.fideliza_movements m WHERE m.card_id=c.id) b ON true
       WHERE c.tenant_id=p_tenant AND c.revoked_at IS NULL),0),
     'recent',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id::text,'card_id',m.card_id,'kind',m.kind,'delta',m.delta,'reference',m.reference,'occurred_at',m.occurred_at) ORDER BY m.id DESC)
       FROM (SELECT * FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant ORDER BY id DESC LIMIT 50) m),'[]'::jsonb));
 END IF;

 -- Se bloquea el programa ANTES de la tarjeta, igual que 2A. Revocar,
 -- reemitir, pausar y registrar movimientos quedan serializados por comercio.
 SELECT * INTO program FROM maxinego_internal.fideliza_programs WHERE tenant_id=p_tenant FOR UPDATE;
 IF program.tenant_id IS NULL OR NOT program.enabled THEN RAISE EXCEPTION 'FID_PAUSED'; END IF;

 raw_token := p_input->>'token';
 IF jsonb_typeof(p_input->'token') IS DISTINCT FROM 'string' OR raw_token !~ '^[0-9a-f]{64}$' THEN
   RAISE EXCEPTION 'FID_QR_INVALID' USING ERRCODE='22023';
 END IF;
 SELECT c.* INTO card FROM maxinego_internal.fideliza_cards c
 WHERE c.tenant_id=p_tenant AND c.revoked_at IS NULL AND c.token_hash=encode(sha256(convert_to(raw_token,'UTF8')),'hex')
 FOR UPDATE;
 IF card.id IS NULL THEN RAISE EXCEPTION 'FID_QR_INVALID'; END IF;
 raw_token := NULL;

 SELECT coalesce(sum(delta),0),max(id) INTO balance,last_id
 FROM maxinego_internal.fideliza_movements WHERE card_id=card.id AND tenant_id=p_tenant;
 IF balance<0 THEN RAISE EXCEPTION 'FID_INVALID'; END IF;

 IF p_action IN ('stamp','redeem') THEN
   IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR p_input->'identity_checked' IS DISTINCT FROM 'true'::jsonb THEN
     RAISE EXCEPTION 'FID_CONFIRM' USING ERRCODE='22023';
   END IF;
   IF jsonb_typeof(p_input->'operation_id') IS DISTINCT FROM 'string' OR
     (p_input->>'operation_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
     RAISE EXCEPTION 'FID_INVALID' USING ERRCODE='22023';
   END IF;
   request_id := (p_input->>'operation_id')::uuid;
   IF p_action='stamp' THEN
     ref := upper(btrim(p_input->>'reference'));
     IF jsonb_typeof(p_input->'reference') IS DISTINCT FROM 'string' OR ref !~ '^LAB-[A-Z0-9][A-Z0-9_-]{0,55}$' THEN
       RAISE EXCEPTION 'FID_REF_INVALID' USING ERRCODE='22023';
     END IF;
     movement_delta := 1;
   ELSE
     ref := NULL;
     movement_delta := -card.goal;
   END IF;

   -- Mismo intento de red: idempotente únicamente si coincide tarjeta y contenido.
   SELECT * INTO prior FROM maxinego_internal.fideliza_movements
   WHERE tenant_id=p_tenant AND operation_id=request_id;
   IF prior.id IS NOT NULL THEN
     IF prior.card_id IS DISTINCT FROM card.id OR prior.kind IS DISTINCT FROM p_action OR prior.reference IS DISTINCT FROM ref THEN
       RAISE EXCEPTION 'FID_REQUEST_CONFLICT';
     END IF;
     replayed := true;
   ELSE
     IF card.revision::text IS DISTINCT FROM p_input->>'card_revision' OR last_id::text IS DISTINCT FROM p_input->>'last_id' THEN
       RAISE EXCEPTION 'FID_STALE';
     END IF;
     IF p_action='stamp' AND EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant AND kind='stamp' AND reference=ref) THEN
       RAISE EXCEPTION 'FID_DUPLICATE_REF';
     END IF;
     IF balance+movement_delta<0 THEN RAISE EXCEPTION 'FID_INSUFFICIENT'; END IF;
     INSERT INTO maxinego_internal.fideliza_movements(tenant_id,card_id,operation_id,kind,delta,reference,actor_id)
     VALUES(p_tenant,card.id,request_id,p_action,movement_delta,ref,actor) RETURNING id INTO last_id;
     balance := balance+movement_delta;
   END IF;
 END IF;

 RETURN jsonb_build_object('card_id',card.id,'profile_id',card.profile_id,'goal',card.goal,'reward',card.reward,
   'card_revision',card.revision,'balance',balance,'available',balance/card.goal,'last_id',last_id::text,'replayed',replayed);
END;
$fn$;

CREATE FUNCTION public.fideliza_visit_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.fideliza_visit_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.fideliza_visit_pilot(uuid,text,jsonb),maxinego_internal.fideliza_visit_pilot(uuid,text,jsonb)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fideliza_visit_pilot(uuid,text,jsonb),maxinego_internal.fideliza_visit_pilot(uuid,text,jsonb)
TO authenticated;
