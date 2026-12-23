-- Fideliza 2C: acreditar una operación registrada del Laboratorio, con QR vigente y verificación humana.
-- No modifica pedidos/citas, no cambia su estado y no crea registros ni backfill.
SET LOCAL lock_timeout='3s';

CREATE FUNCTION maxinego_internal.fideliza_source_eligible(p_tenant uuid,p_profile uuid,p_ref text,p_lock boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $fn$
DECLARE
 source_id uuid;
 source_kind text;
 item record;
 key text;
 phone text;
 name_normalized text;
 email_normalized text;
 international boolean;
 profile_hash text;
BEGIN
 IF p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR auth.uid() IS NULL
   OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN RETURN false; END IF;
 IF p_ref IS NULL OR p_ref !~ '^LAB-OP-(ORDER|APPT)-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$' THEN RETURN false; END IF;
 source_kind := split_part(p_ref,'-',3);
 source_id := right(p_ref,36)::uuid;
 SELECT key_hash INTO profile_hash FROM public.merchant_customer_profiles WHERE tenant_id=p_tenant AND id=p_profile;
 IF profile_hash IS NULL THEN RETURN false; END IF;
 IF source_kind='ORDER' THEN
   IF p_lock THEN PERFORM 1 FROM public.orders WHERE tenant_id=p_tenant AND id=source_id FOR UPDATE; IF NOT FOUND THEN RETURN false; END IF; END IF;
   SELECT customer_id,customer_name,customer_phone,customer_email,status::text AS status,created_at INTO item
     FROM public.orders WHERE tenant_id=p_tenant AND id=source_id;
   IF NOT FOUND OR item.status IS DISTINCT FROM 'completado' OR (item.created_at IS NULL OR item.created_at > clock_timestamp()) THEN RETURN false; END IF;
 ELSE
   IF p_lock THEN PERFORM 1 FROM public.appointments WHERE tenant_id=p_tenant AND id=source_id FOR UPDATE; IF NOT FOUND THEN RETURN false; END IF; END IF;
   SELECT customer_id,customer_name,customer_phone,customer_email,status::text AS status,created_at,date,start_time,duration_minutes INTO item
     FROM public.appointments WHERE tenant_id=p_tenant AND id=source_id;
   IF NOT FOUND OR item.status IS DISTINCT FROM 'confirmed' OR (item.created_at IS NULL OR item.created_at > clock_timestamp())
     OR item.date IS NULL OR item.start_time IS NULL OR item.start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
     OR item.duration_minutes IS NULL OR item.duration_minutes NOT BETWEEN 1 AND 1440 THEN RETURN false; END IF;
   IF (item.date+item.start_time::time+make_interval(mins=>item.duration_minutes)) AT TIME ZONE 'America/La_Paz' > clock_timestamp() THEN RETURN false; END IF;
 END IF;
 IF item.customer_id IS NOT NULL THEN
   key := 'account:'||item.customer_id::text;
 ELSE
   -- Mismo criterio conservador de Clientes. No une por teléfono solamente.
   phone := btrim(coalesce(item.customer_phone,''));
   IF phone !~ '^\+?[0-9 ().-]+$' THEN RETURN false; END IF;
   international := left(phone,1)='+' OR left(phone,2)='00';
   IF left(phone,2)='00' THEN phone:=substr(phone,3); END IF;
   phone := regexp_replace(phone,'[^0-9]','','g');
   IF phone !~ '^[1-9][0-9]{6,14}$' THEN RETURN false; END IF;
   IF NOT international AND length(phone)=8 THEN phone:='591'||phone;
   ELSIF left(phone,3)='591' THEN IF length(phone)<>11 THEN RETURN false; END IF;
   ELSIF NOT international AND length(phone)<9 THEN RETURN false;
   ELSIF left(phone,1)='1' AND length(phone)<>11 THEN RETURN false; END IF;
   name_normalized := lower(normalize(btrim(regexp_replace(coalesce(item.customer_name,''),'[[:space:]]+',' ','g')),NFC));
   email_normalized := lower(btrim(regexp_replace(coalesce(item.customer_email,''),'[[:space:]]+',' ','g')));
   IF length(name_normalized)<2 THEN RETURN false; END IF;
   key := 'declared:['||to_json(phone)::text||','||to_json(name_normalized)::text||','||to_json(email_normalized)::text||']';
 END IF;
 RETURN profile_hash=encode(sha256(convert_to(p_tenant::text||chr(10)||key,'UTF8')),'hex');
END;
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.fideliza_source_eligible(uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;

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
     'available',coalesce((SELECT sum(coalesce(b.balance,0)/c.goal) FROM maxinego_internal.fideliza_cards c
       LEFT JOIN LATERAL (SELECT sum(delta) AS balance FROM maxinego_internal.fideliza_movements m WHERE m.card_id=c.id) b ON true
       WHERE c.tenant_id=p_tenant AND c.revoked_at IS NULL
         AND NOT EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements x WHERE x.card_id=c.id AND x.reference LIKE 'LAB-OP-%'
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
 IF balance<0 THEN RAISE EXCEPTION 'FID_INVALID'; END IF;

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
       FOR linked_ref IN SELECT reference FROM maxinego_internal.fideliza_movements
         WHERE card_id=card.id AND reference LIKE 'LAB-OP-%' ORDER BY reference LOOP
         IF NOT maxinego_internal.fideliza_source_eligible(p_tenant,card.profile_id,linked_ref,true) THEN
           RAISE EXCEPTION 'FID_SOURCE_REVIEW';
         END IF;
       END LOOP;
     END IF;
     IF balance+movement_delta<0 THEN RAISE EXCEPTION 'FID_INSUFFICIENT'; END IF;
     INSERT INTO maxinego_internal.fideliza_movements(tenant_id,card_id,operation_id,kind,delta,reference,actor_id)
     VALUES(p_tenant,card.id,request_id,CASE WHEN p_action='linked_stamp' THEN 'stamp' ELSE p_action END,movement_delta,ref,actor) RETURNING id INTO last_id;
     balance := balance+movement_delta;
   END IF;
 END IF;

 SELECT EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements x WHERE x.card_id=card.id
   AND x.reference LIKE 'LAB-OP-%' AND NOT maxinego_internal.fideliza_source_eligible(p_tenant,card.profile_id,x.reference,false)) INTO review_needed;
 RETURN jsonb_build_object('card_id',card.id,'profile_id',card.profile_id,'goal',card.goal,'reward',card.reward,
   'card_revision',card.revision,'balance',balance,'available',balance/card.goal,'last_id',last_id::text,'replayed',replayed,'needs_review',review_needed,
   'stamp_mode', CASE WHEN EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements m WHERE m.card_id=card.id AND m.kind='stamp' AND m.reference LIKE 'LAB-OP-%') THEN 'linked'
     WHEN EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements m WHERE m.card_id=card.id AND m.kind='stamp') THEN 'manual' ELSE null END,
   'credited_refs',coalesce((SELECT jsonb_agg(m.reference ORDER BY m.id) FROM maxinego_internal.fideliza_movements m
     WHERE m.card_id=card.id AND m.kind='stamp' AND m.reference LIKE 'LAB-OP-%'),'[]'::jsonb));
END;
$fn$;
