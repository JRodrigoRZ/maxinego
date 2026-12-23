-- Fideliza 2D: reportes y ajustes compensatorios, piloto exclusivo.
-- No borra movimientos, no altera pedidos/citas, no cambia beneficios entregados.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.fideliza_adjustments(
  movement_id bigint PRIMARY KEY REFERENCES maxinego_internal.fideliza_movements(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL UNIQUE,
  actor_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text NOT NULL DEFAULT 'source_invalid' CHECK(reason='source_invalid')
);
CREATE INDEX fideliza_adjustments_date_idx ON maxinego_internal.fideliza_adjustments(occurred_at DESC,movement_id DESC);
ALTER TABLE maxinego_internal.fideliza_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.fideliza_adjustments FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.fideliza_report_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $fn$
DECLARE
 actor uuid:=auth.uid();
 source maxinego_internal.fideliza_movements%ROWTYPE;
 card maxinego_internal.fideliza_cards%ROWTYPE;
 prior maxinego_internal.fideliza_adjustments%ROWTYPE;
 request_id uuid;
 selected_id bigint;
 latest bigint;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
   OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
   RAISE EXCEPTION 'FID_FORBIDDEN' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_action IS NULL OR p_action NOT IN ('report','reconcile') THEN
   RAISE EXCEPTION 'FID_INVALID' USING ERRCODE='22023';
 END IF;
 IF p_action='report' THEN
   RETURN (WITH
    movement_rows AS MATERIALIZED (
       SELECT m.*,a.movement_id IS NOT NULL AS adjusted,a.occurred_at AS adjusted_at,
         c.profile_id,c.revision,c.revoked_at,c.goal,
         CASE WHEN m.kind='stamp' AND m.reference LIKE 'LAB-OP-%' AND a.movement_id IS NULL
           THEN NOT maxinego_internal.fideliza_source_eligible(p_tenant,c.profile_id,m.reference,false) ELSE false END AS review
       FROM maxinego_internal.fideliza_movements m
       JOIN maxinego_internal.fideliza_cards c ON c.id=m.card_id AND c.tenant_id=p_tenant
       LEFT JOIN maxinego_internal.fideliza_adjustments a ON a.movement_id=m.id
       WHERE m.tenant_id=p_tenant
     ),
     card_balances AS MATERIALIZED (
       SELECT c.id,c.profile_id,c.revision,c.revoked_at,c.goal,
         coalesce(sum(m.delta),0)-count(*) FILTER(WHERE m.adjusted) AS net,
         coalesce(bool_or(m.review),false) AS review,max(m.id) AS last_id
       FROM maxinego_internal.fideliza_cards c LEFT JOIN movement_rows m ON m.card_id=c.id
       WHERE c.tenant_id=p_tenant GROUP BY c.id
     )
     SELECT jsonb_build_object(
       'enabled',coalesce((SELECT enabled FROM maxinego_internal.fideliza_programs WHERE tenant_id=p_tenant),false),
       'active_cards',(SELECT count(*) FROM card_balances WHERE revoked_at IS NULL),
       'revoked_cards',(SELECT count(*) FROM card_balances WHERE revoked_at IS NOT NULL),
       'orders',(SELECT count(*) FROM movement_rows WHERE kind='stamp' AND reference LIKE 'LAB-OP-ORDER-%'),
       'services',(SELECT count(*) FROM movement_rows WHERE kind='stamp' AND reference LIKE 'LAB-OP-APPT-%'),
       'simulations',(SELECT count(*) FROM movement_rows WHERE kind='stamp' AND reference NOT LIKE 'LAB-OP-%'),
       'adjustments',(SELECT count(*) FROM movement_rows WHERE adjusted),
       'redeemed',(SELECT count(*) FROM movement_rows WHERE kind='redeem'),
       'available',coalesce((SELECT sum(greatest(net,0)/goal) FROM card_balances WHERE revoked_at IS NULL AND NOT review),0),
       'compensation_due',coalesce((SELECT sum(greatest(-net,0)) FROM card_balances WHERE revoked_at IS NULL),0),
       'pending_reviews',(SELECT count(*) FROM movement_rows WHERE review),
       'reviews',coalesce((SELECT jsonb_agg(jsonb_build_object('movement_id',m.id::text,'card_id',m.card_id,'profile_id',m.profile_id,'reference',m.reference,'occurred_at',m.occurred_at,'card_revision',b.revision,'last_id',b.last_id::text,'net_balance',b.net,'revoked',b.revoked_at IS NOT NULL) ORDER BY m.id)
         FROM (SELECT * FROM movement_rows WHERE review ORDER BY id LIMIT 50) m JOIN card_balances b ON b.id=m.card_id),'[]'::jsonb),
       'recent_adjustments',coalesce((SELECT jsonb_agg(jsonb_build_object('movement_id',m.id::text,'card_id',m.card_id,'profile_id',m.profile_id,'reference',m.reference,'occurred_at',m.adjusted_at) ORDER BY m.adjusted_at DESC,m.id DESC)
         FROM (SELECT * FROM movement_rows WHERE adjusted ORDER BY adjusted_at DESC,id DESC LIMIT 50) m),'[]'::jsonb)
     ));
 END IF;
 IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(p_input->'movement_id') IS DISTINCT FROM 'string'
   OR (p_input->>'movement_id') !~ '^[1-9][0-9]{0,17}$'
   OR jsonb_typeof(p_input->'operation_id') IS DISTINCT FROM 'string'
   OR (p_input->>'operation_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
   RAISE EXCEPTION 'FID_CONFIRM';
 END IF;
 selected_id:=(p_input->>'movement_id')::bigint;
 request_id:=(p_input->>'operation_id')::uuid;
 -- Serializa con todas las mutaciones 2A/2B/2C, incluso programa pausado.
 PERFORM 1 FROM maxinego_internal.fideliza_programs WHERE tenant_id=p_tenant FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FID_SOURCE_INVALID'; END IF;
 SELECT * INTO source FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant AND id=selected_id AND kind='stamp' AND reference LIKE 'LAB-OP-%';
 IF NOT FOUND THEN RAISE EXCEPTION 'FID_SOURCE_INVALID'; END IF;
 SELECT * INTO card FROM maxinego_internal.fideliza_cards WHERE tenant_id=p_tenant AND id=source.card_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FID_SOURCE_INVALID'; END IF;
 SELECT * INTO prior FROM maxinego_internal.fideliza_adjustments WHERE operation_id=request_id;
 IF FOUND THEN
   IF prior.movement_id<>source.id THEN RAISE EXCEPTION 'FID_REQUEST_CONFLICT'; END IF;
   RETURN jsonb_build_object('movement_id',source.id::text,'replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM maxinego_internal.fideliza_adjustments WHERE movement_id=source.id) THEN RAISE EXCEPTION 'FID_ALREADY_ADJUSTED'; END IF;
 SELECT max(id) INTO latest FROM maxinego_internal.fideliza_movements WHERE card_id=card.id AND tenant_id=p_tenant;
 IF card.revision::text IS DISTINCT FROM p_input->>'card_revision' OR latest::text IS DISTINCT FROM p_input->>'last_id' THEN
   RAISE EXCEPTION 'FID_STALE';
 END IF;
 -- La operación debe seguir inválida al confirmar. Nunca ajusta un sello válido.
 IF maxinego_internal.fideliza_source_eligible(p_tenant,card.profile_id,source.reference,true) THEN RAISE EXCEPTION 'FID_SOURCE_VALID'; END IF;
 INSERT INTO maxinego_internal.fideliza_adjustments(movement_id,operation_id,actor_id) VALUES(source.id,request_id,actor);
 UPDATE maxinego_internal.fideliza_cards SET revision=gen_random_uuid() WHERE id=card.id AND tenant_id=p_tenant;
 RETURN jsonb_build_object('movement_id',source.id::text,'replayed',false);
END;
$fn$;
CREATE FUNCTION public.fideliza_report_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.fideliza_report_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION maxinego_internal.fideliza_report_pilot(uuid,text,jsonb),public.fideliza_report_pilot(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.fideliza_report_pilot(uuid,text,jsonb),public.fideliza_report_pilot(uuid,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION maxinego_internal.fideliza_visit_pilot(p_tenant uuid,p_action text,p_input jsonb)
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
 review_needed boolean := false;
 linked_ref text;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
   OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
   RAISE EXCEPTION 'FID_FORBIDDEN' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_action IS NULL OR
   p_action NOT IN ('read','lookup','stamp','redeem','linked_stamp') THEN
   RAISE EXCEPTION 'FID_INVALID' USING ERRCODE='22023';
 END IF;

 IF p_action='read' THEN
   RETURN jsonb_build_object(
     'enabled',coalesce((SELECT enabled FROM maxinego_internal.fideliza_programs WHERE tenant_id=p_tenant),false),
     'issued_stamps',(SELECT count(*) FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant AND kind='stamp'),
     'redeemed',(SELECT count(*) FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant AND kind='redeem'),
     'available',coalesce((SELECT sum(greatest(coalesce(b.balance,0)-coalesce(a.adjusted,0),0)/c.goal) FROM maxinego_internal.fideliza_cards c
       LEFT JOIN LATERAL (SELECT sum(delta) AS balance FROM maxinego_internal.fideliza_movements m WHERE m.card_id=c.id) b ON true
       LEFT JOIN LATERAL (SELECT count(*) AS adjusted FROM maxinego_internal.fideliza_adjustments a JOIN maxinego_internal.fideliza_movements m ON m.id=a.movement_id WHERE m.card_id=c.id) a ON true
       WHERE c.tenant_id=p_tenant AND c.revoked_at IS NULL
         AND NOT EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements x WHERE x.card_id=c.id AND x.reference LIKE 'LAB-OP-%' AND NOT EXISTS(SELECT 1 FROM maxinego_internal.fideliza_adjustments a WHERE a.movement_id=x.id)
         AND NOT maxinego_internal.fideliza_source_eligible(p_tenant,c.profile_id,x.reference,false))),0),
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
 balance:=balance-(SELECT count(*) FROM maxinego_internal.fideliza_adjustments a JOIN maxinego_internal.fideliza_movements m ON m.id=a.movement_id WHERE m.card_id=card.id);

 IF p_action IN ('stamp','redeem','linked_stamp') THEN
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
     IF jsonb_typeof(p_input->'reference') IS DISTINCT FROM 'string' OR (ref !~ '^LAB-[A-Z0-9][A-Z0-9_-]{0,55}$' OR ref LIKE 'LAB-OP-%') THEN
       RAISE EXCEPTION 'FID_REF_INVALID' USING ERRCODE='22023';
     END IF;
     movement_delta := 1;
   ELSIF p_action='linked_stamp' THEN
     IF jsonb_typeof(p_input->'source_id') IS DISTINCT FROM 'string' OR
       (p_input->>'source_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR coalesce(p_input->>'source_kind','') NOT IN ('order','appointment') THEN
       RAISE EXCEPTION 'FID_SOURCE_INVALID';
     END IF;
     IF p_input->>'source_kind'='appointment' AND p_input->'attendance_confirmed' IS DISTINCT FROM 'true'::jsonb THEN
       RAISE EXCEPTION 'FID_ATTENDANCE';
     END IF;
     ref := 'LAB-OP-'||CASE WHEN p_input->>'source_kind'='order' THEN 'ORDER-' ELSE 'APPT-' END||upper(((p_input->>'source_id')::uuid)::text);
     movement_delta := 1;
   ELSE
     ref := NULL;
     movement_delta := -card.goal;
   END IF;

   -- Mismo intento de red: idempotente únicamente si coincide tarjeta y contenido.
   SELECT * INTO prior FROM maxinego_internal.fideliza_movements
   WHERE tenant_id=p_tenant AND operation_id=request_id;
   IF prior.id IS NOT NULL THEN
     IF prior.card_id IS DISTINCT FROM card.id OR prior.kind IS DISTINCT FROM (CASE WHEN p_action='linked_stamp' THEN 'stamp' ELSE p_action END) OR prior.reference IS DISTINCT FROM ref THEN
       RAISE EXCEPTION 'FID_REQUEST_CONFLICT';
     END IF;
     replayed := true;
   ELSE
     IF card.revision::text IS DISTINCT FROM p_input->>'card_revision' OR last_id::text IS DISTINCT FROM p_input->>'last_id' THEN
       RAISE EXCEPTION 'FID_STALE';
     END IF;
     IF p_action IN ('stamp','linked_stamp') AND EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements WHERE tenant_id=p_tenant AND kind='stamp' AND reference=ref) THEN
       RAISE EXCEPTION 'FID_DUPLICATE_REF';
     END IF;
     -- Una tarjeta de simulación no mezcla sellos con operaciones registradas.
     IF (p_action='linked_stamp' AND EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements WHERE card_id=card.id AND kind='stamp' AND reference NOT LIKE 'LAB-OP-%'))
       OR (p_action='stamp' AND EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements WHERE card_id=card.id AND kind='stamp' AND reference LIKE 'LAB-OP-%')) THEN
       RAISE EXCEPTION 'FID_MODE_CONFLICT';
     END IF;
     IF p_action='linked_stamp' AND NOT maxinego_internal.fideliza_source_eligible(p_tenant,card.profile_id,ref,true) THEN
       RAISE EXCEPTION 'FID_SOURCE_INVALID';
     END IF;
     -- No canjear un saldo que contiene una operación modificada o anulada.
     -- Bloqueamos las filas de origen hasta confirmar el canje.
     IF p_action='redeem' THEN
       FOR linked_ref IN SELECT m.reference FROM maxinego_internal.fideliza_movements m
         WHERE m.card_id=card.id AND m.reference LIKE 'LAB-OP-%'
           AND NOT EXISTS(SELECT 1 FROM maxinego_internal.fideliza_adjustments a WHERE a.movement_id=m.id) ORDER BY m.reference LOOP
         IF NOT maxinego_internal.fideliza_source_eligible(p_tenant,card.profile_id,linked_ref,true) THEN
           RAISE EXCEPTION 'FID_SOURCE_REVIEW';
         END IF;
       END LOOP;
     END IF;
     IF p_action='redeem' AND balance+movement_delta<0 THEN RAISE EXCEPTION 'FID_INSUFFICIENT'; END IF;
     INSERT INTO maxinego_internal.fideliza_movements(tenant_id,card_id,operation_id,kind,delta,reference,actor_id)
     VALUES(p_tenant,card.id,request_id,CASE WHEN p_action='linked_stamp' THEN 'stamp' ELSE p_action END,movement_delta,ref,actor) RETURNING id INTO last_id;
     balance := balance+movement_delta;
   END IF;
 END IF;

 SELECT EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements x WHERE x.card_id=card.id
   AND x.reference LIKE 'LAB-OP-%' AND NOT EXISTS(SELECT 1 FROM maxinego_internal.fideliza_adjustments a WHERE a.movement_id=x.id) AND NOT maxinego_internal.fideliza_source_eligible(p_tenant,card.profile_id,x.reference,false)) INTO review_needed;
 RETURN jsonb_build_object('card_id',card.id,'profile_id',card.profile_id,'goal',card.goal,'reward',card.reward,
   'card_revision',card.revision,'balance',greatest(balance,0),'available',greatest(balance,0)/card.goal,'compensation_due',greatest(-balance,0),'last_id',last_id::text,'replayed',replayed,'needs_review',review_needed,
   'stamp_mode', CASE WHEN EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements m WHERE m.card_id=card.id AND m.kind='stamp' AND m.reference LIKE 'LAB-OP-%') THEN 'linked'
     WHEN EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements m WHERE m.card_id=card.id AND m.kind='stamp') THEN 'manual' ELSE null END,
   'credited_refs',coalesce((SELECT jsonb_agg(m.reference ORDER BY m.id) FROM maxinego_internal.fideliza_movements m
     WHERE m.card_id=card.id AND m.kind='stamp' AND m.reference LIKE 'LAB-OP-%'),'[]'::jsonb));
END;
$fn$;
