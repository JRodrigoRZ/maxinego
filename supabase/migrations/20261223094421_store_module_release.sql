-- BEGIN ENTITLEMENT RELEASE
-- Habilitación comercial explícita y aislada por comercio. Sin backfill, sin activar
-- a ningún comercio real, sin cambiar precios, pagos, pedidos, reservas ni planes.
SET LOCAL lock_timeout='4s';

CREATE TABLE maxinego_internal.store_module_entitlements (
 tenant_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
 module text NOT NULL CHECK(module IN ('clientes','fideliza','referidos','billar')),
 enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_by uuid NOT NULL,
 PRIMARY KEY(tenant_id,module)
);
ALTER TABLE maxinego_internal.store_module_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.store_module_entitlements FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE maxinego_internal.store_module_changes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
 module text NOT NULL CHECK(module IN ('clientes','fideliza','referidos','billar')),
 enabled boolean NOT NULL,
 changed_by uuid NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE maxinego_internal.store_module_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.store_module_changes FROM PUBLIC,anon,authenticated,service_role;

-- Los roles y estado se verifican en servidor. El único laboratorio permanece
-- aislado y conserva sus cuatro módulos aunque no sea una tienda pública.
CREATE FUNCTION maxinego_internal.module_enabled(p_tenant uuid,p_module text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce(auth.uid() IS NOT NULL AND maxinego_internal.is_tenant_admin(p_tenant) IS TRUE
  AND p_module IN ('clientes','fideliza','referidos','billar')
  AND EXISTS(SELECT 1 FROM public.stores s WHERE s.id=p_tenant AND
   (s.id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR
    (s.status::text IN ('activo','prueba') AND s.plan_id::text IN ('basic','pro') AND
     (p_module<>'billar' OR s.store_type::text IN ('servicios','general')) AND
     EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements e WHERE e.tenant_id=s.id AND e.module=p_module AND e.enabled)
     AND (p_module<>'fideliza' OR EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements e WHERE e.tenant_id=s.id AND e.module='clientes' AND e.enabled))
    )
   )),false)
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.module_enabled(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.module_enabled(uuid,text) TO authenticated;

-- Los RPC que escriben toman bloqueo compartido antes de tocar sus tablas; el
-- interruptor toma bloqueo exclusivo del mismo registro. Sin autoactivación.
CREATE FUNCTION maxinego_internal.module_enabled_locked(p_tenant uuid,p_module text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF auth.uid() IS NULL OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE OR p_module IS NULL OR p_module NOT IN ('clientes','fideliza','referidos','billar') THEN RETURN false; END IF;
 IF p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid THEN
   PERFORM 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant AND module=p_module FOR SHARE;
 END IF;
 RETURN maxinego_internal.module_enabled(p_tenant,p_module);
END;
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.module_enabled_locked(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.get_store_modules(p_tenant uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF auth.uid() IS NULL OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.stores WHERE id=p_tenant) THEN
  RAISE EXCEPTION 'Módulos no autorizados' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object('clientes',maxinego_internal.module_enabled(p_tenant,'clientes'),'fideliza',maxinego_internal.module_enabled(p_tenant,'fideliza'),'referidos',maxinego_internal.module_enabled(p_tenant,'referidos'),'billar',maxinego_internal.module_enabled(p_tenant,'billar'));
END;
$fn$;
CREATE FUNCTION public.get_store_modules(p_tenant uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.get_store_modules(p_tenant); $$;
REVOKE ALL ON FUNCTION public.get_store_modules(uuid),maxinego_internal.get_store_modules(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_store_modules(uuid),maxinego_internal.get_store_modules(uuid) TO authenticated;
-- END ENTITLEMENT RELEASE

-- BEGIN FIDELIZA RELEASE
-- Clientes and Fideliza: activate per tenant, with no copying of pilot data.
-- module_enabled(uuid,text) is defined in the preceding common migration portion.
ALTER TABLE public.merchant_customer_profiles DROP CONSTRAINT merchant_customer_profiles_pilot;
ALTER TABLE public.merchant_customer_profiles ADD CONSTRAINT merchant_customer_profiles_tenant_pk UNIQUE (tenant_id,id);
DROP POLICY customer_profiles_select ON public.merchant_customer_profiles;
DROP POLICY customer_profiles_insert ON public.merchant_customer_profiles;
DROP POLICY customer_profiles_update ON public.merchant_customer_profiles;
CREATE POLICY customer_profiles_select ON public.merchant_customer_profiles FOR SELECT TO authenticated
  USING (maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));
CREATE POLICY customer_profiles_insert ON public.merchant_customer_profiles FOR INSERT TO authenticated
  WITH CHECK (maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));
CREATE POLICY customer_profiles_update ON public.merchant_customer_profiles FOR UPDATE TO authenticated
  USING (maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'))
  WITH CHECK (maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));

ALTER TABLE maxinego_internal.fideliza_programs DROP CONSTRAINT fideliza_programs_tenant_id_check;
ALTER TABLE maxinego_internal.fideliza_cards DROP CONSTRAINT fideliza_cards_tenant_id_check;
ALTER TABLE maxinego_internal.fideliza_movements DROP CONSTRAINT fideliza_movements_tenant_id_check;
-- Composite foreign keys maintain isolation even for future privileged code.
ALTER TABLE maxinego_internal.fideliza_cards ADD CONSTRAINT fideliza_cards_tenant_pk UNIQUE(tenant_id,id);
ALTER TABLE maxinego_internal.fideliza_cards ADD CONSTRAINT fideliza_cards_profile_tenant_fk
  FOREIGN KEY (tenant_id,profile_id) REFERENCES public.merchant_customer_profiles(tenant_id,id) ON DELETE CASCADE;
ALTER TABLE maxinego_internal.fideliza_movements ADD CONSTRAINT fideliza_movements_card_tenant_fk
  FOREIGN KEY (tenant_id,card_id) REFERENCES maxinego_internal.fideliza_cards(tenant_id,id) ON DELETE CASCADE;
-- Preserve explicit version of the participant's acceptance. Pilot consent never becomes live consent.
ALTER TABLE maxinego_internal.fideliza_cards DROP CONSTRAINT fideliza_cards_consent_version_check;
ALTER TABLE maxinego_internal.fideliza_cards ADD CONSTRAINT fideliza_cards_consent_scope CHECK (
  (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND consent_version='fideliza-pilot-2a-v1') OR
  (tenant_id <> '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND consent_version='fideliza-live-v1')
);
-- Simulations are permanently limited to the Lab, including direct privileged inserts.
ALTER TABLE maxinego_internal.fideliza_movements ADD CONSTRAINT fideliza_live_linked_only CHECK (
  tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR kind='redeem' OR reference ~ '^LAB-OP-(ORDER|APPT)-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$'
);


CREATE OR REPLACE FUNCTION maxinego_internal.fideliza_pilot(p_tenant uuid, p_action text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  actor uuid := auth.uid();
  program maxinego_internal.fideliza_programs%ROWTYPE;
  card maxinego_internal.fideliza_cards%ROWTYPE;
  raw_token text;
  next_goal integer;
  next_reward text;
  next_theme text;
  next_enabled boolean;
  row_count integer;
BEGIN
  IF actor IS NULL OR (maxinego_internal.module_enabled_locked(p_tenant,'fideliza') IS NOT TRUE OR maxinego_internal.module_enabled(p_tenant,'clientes') IS NOT TRUE)
    OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
    RAISE EXCEPTION 'Fideliza no autorizado' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Datos inválidos' USING ERRCODE='22023';
  END IF;

  IF p_action = 'read' THEN
    RETURN jsonb_build_object(
      'program',(SELECT jsonb_build_object('goal',p.goal,'reward',p.reward,'theme',p.theme,'enabled',p.enabled,'revision',p.revision)
                 FROM maxinego_internal.fideliza_programs p WHERE p.tenant_id=p_tenant),
      'cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'profile_id',c.profile_id,'goal',c.goal,'reward',c.reward,'theme',c.theme,'consent_at',c.consent_at,'revision',c.revision,'revoked_at',c.revoked_at) ORDER BY c.consent_at,c.id)
                 FROM maxinego_internal.fideliza_cards c WHERE c.tenant_id=p_tenant),'[]'::jsonb));
  END IF;

  -- Todas las mutaciones se serializan por el programa del comercio.
  SELECT * INTO program FROM maxinego_internal.fideliza_programs WHERE tenant_id=p_tenant FOR UPDATE;

  IF p_action = 'configure' THEN
    IF jsonb_typeof(p_input->'goal') IS DISTINCT FROM 'number'
      OR (p_input->>'goal') !~ '^(2|3|4|5|6|7|8|9|10)$'
      OR jsonb_typeof(p_input->'reward') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_input->'theme') IS DISTINCT FROM 'string'
      OR jsonb_typeof(p_input->'enabled') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Configuración inválida' USING ERRCODE='22023';
    END IF;
    next_goal := (p_input->>'goal')::integer;
    next_reward := btrim(p_input->>'reward');
    next_theme := p_input->>'theme';
    next_enabled := (p_input->>'enabled')::boolean;
    IF char_length(next_reward) NOT BETWEEN 3 AND 100 OR next_theme NOT IN ('indigo','ocean','coral') THEN
      RAISE EXCEPTION 'Configuración inválida' USING ERRCODE='22023';
    END IF;
    IF program.tenant_id IS NULL THEN
      IF p_input->>'revision' IS NOT NULL THEN RAISE EXCEPTION 'Actualizá el programa'; END IF;
      INSERT INTO maxinego_internal.fideliza_programs(tenant_id,goal,reward,theme,enabled,updated_by)
      VALUES(p_tenant,next_goal,next_reward,next_theme,next_enabled,actor)
      ON CONFLICT (tenant_id) DO NOTHING;
      GET DIAGNOSTICS row_count = ROW_COUNT;
      IF row_count <> 1 THEN RAISE EXCEPTION 'Actualizá el programa'; END IF;
    ELSE
      IF program.revision::text IS DISTINCT FROM p_input->>'revision' THEN RAISE EXCEPTION 'Actualizá el programa'; END IF;
      IF (program.goal<>next_goal OR program.reward<>next_reward OR program.theme<>next_theme) AND EXISTS(
        SELECT 1 FROM maxinego_internal.fideliza_cards WHERE tenant_id=p_tenant) THEN
        RAISE EXCEPTION 'Las reglas emitidas quedan protegidas';
      END IF;
      UPDATE maxinego_internal.fideliza_programs SET goal=next_goal,reward=next_reward,theme=next_theme,
        enabled=next_enabled,revision=gen_random_uuid(),updated_at=now(),updated_by=actor WHERE tenant_id=p_tenant;
    END IF;
    RETURN jsonb_build_object('ok',true);
  END IF;

  IF program.tenant_id IS NULL THEN RAISE EXCEPTION 'Configurá el programa primero'; END IF;
  IF p_action = 'issue' THEN
    IF NOT program.enabled OR program.revision::text IS DISTINCT FROM p_input->>'revision' THEN
      RAISE EXCEPTION 'Programa pausado o modificado';
    END IF;
    IF p_input->'consent' IS DISTINCT FROM 'true'::jsonb OR p_input->'identity_checked' IS DISTINCT FROM 'true'::jsonb THEN
      RAISE EXCEPTION 'Falta conformidad o verificación presencial' USING ERRCODE='22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.merchant_customer_profiles cp
      WHERE cp.tenant_id=p_tenant AND cp.id=(p_input->>'profile_id')::uuid) THEN
      RAISE EXCEPTION 'Ficha no disponible' USING ERRCODE='22023';
    END IF;
    -- Una segunda solicitud jamás reemite ni sobrescribe la credencial.
    raw_token := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
    INSERT INTO maxinego_internal.fideliza_cards(tenant_id,profile_id,token_hash,goal,reward,theme,attested_by,consent_version)
    VALUES(p_tenant,(p_input->>'profile_id')::uuid,encode(sha256(convert_to(raw_token,'UTF8')),'hex'),program.goal,program.reward,program.theme,actor,CASE WHEN p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid THEN 'fideliza-pilot-2a-v1' ELSE 'fideliza-live-v1' END)
    ON CONFLICT(tenant_id,profile_id) DO NOTHING RETURNING * INTO card;
    IF card.id IS NULL THEN RAISE EXCEPTION 'Ya existe una tarjeta para esta ficha'; END IF;
    INSERT INTO maxinego_internal.fideliza_card_events(card_id,kind,actor_id) VALUES(card.id,'issued',actor);
    RETURN jsonb_build_object('id',card.id,'token',raw_token,'revision',card.revision,'goal',card.goal,'reward',card.reward,'theme',card.theme);
  END IF;

  IF p_action NOT IN ('rotate','revoke') OR p_action IS NULL THEN
    RAISE EXCEPTION 'Acción no disponible' USING ERRCODE='22023';
  END IF;
  SELECT * INTO card FROM maxinego_internal.fideliza_cards
    WHERE tenant_id=p_tenant AND id=(p_input->>'id')::uuid FOR UPDATE;
  IF card.id IS NULL OR card.revoked_at IS NOT NULL OR card.revision::text IS DISTINCT FROM p_input->>'revision' THEN
    RAISE EXCEPTION 'Tarjeta no disponible o modificada';
  END IF;
  IF p_action = 'rotate' THEN
    IF NOT program.enabled OR p_input->'identity_checked' IS DISTINCT FROM 'true'::jsonb THEN
      RAISE EXCEPTION 'Programa pausado o titular no verificado';
    END IF;
    raw_token := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
    UPDATE maxinego_internal.fideliza_cards SET token_hash=encode(sha256(convert_to(raw_token,'UTF8')),'hex'),
      revision=gen_random_uuid() WHERE id=card.id RETURNING * INTO card;
    INSERT INTO maxinego_internal.fideliza_card_events(card_id,kind,actor_id) VALUES(card.id,'rotated',actor);
    RETURN jsonb_build_object('id',card.id,'token',raw_token,'revision',card.revision,'goal',card.goal,'reward',card.reward,'theme',card.theme);
  END IF;
  UPDATE maxinego_internal.fideliza_cards SET token_hash=NULL,revoked_at=now(),revision=gen_random_uuid() WHERE id=card.id;
  INSERT INTO maxinego_internal.fideliza_card_events(card_id,kind,actor_id) VALUES(card.id,'revoked',actor);
  RETURN jsonb_build_object('ok',true);
END;
$fn$;

CREATE OR REPLACE FUNCTION maxinego_internal.fideliza_source_eligible(p_tenant uuid,p_profile uuid,p_ref text,p_lock boolean)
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
 IF (maxinego_internal.module_enabled(p_tenant,'fideliza') IS NOT TRUE OR maxinego_internal.module_enabled(p_tenant,'clientes') IS NOT TRUE) OR auth.uid() IS NULL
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

CREATE OR REPLACE FUNCTION maxinego_internal.fideliza_report_pilot(p_tenant uuid,p_action text,p_input jsonb)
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
 IF actor IS NULL OR (maxinego_internal.module_enabled_locked(p_tenant,'fideliza') IS NOT TRUE OR maxinego_internal.module_enabled(p_tenant,'clientes') IS NOT TRUE)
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
 IF actor IS NULL OR (maxinego_internal.module_enabled_locked(p_tenant,'fideliza') IS NOT TRUE OR maxinego_internal.module_enabled(p_tenant,'clientes') IS NOT TRUE)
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
     IF p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid THEN RAISE EXCEPTION 'FID_REF_INVALID' USING ERRCODE='22023'; END IF;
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
-- END FIDELIZA RELEASE

-- BEGIN BILLAR RELEASE
-- Billar: habilitación controlada por comercio (se aplica tras la migración de módulos).
-- Se preservan las tablas, FKs compuestas, datos del Laboratorio, grants, RLS y bloqueos.
-- Sin reservas públicas, cargos automáticos, movimientos de inventario ni integración de ventas.
ALTER TABLE maxinego_internal.billiards_config_pilot DROP CONSTRAINT billiards_config_pilot_tenant_id_check;
ALTER TABLE maxinego_internal.billiards_tables_pilot DROP CONSTRAINT billiards_tables_pilot_tenant_id_check;
ALTER TABLE maxinego_internal.billiards_reservations_pilot DROP CONSTRAINT billiards_reservations_pilot_tenant_id_check;
ALTER TABLE maxinego_internal.billiards_sessions_pilot DROP CONSTRAINT billiards_sessions_pilot_tenant_id_check;
ALTER TABLE maxinego_internal.billiards_consumptions_pilot DROP CONSTRAINT billiards_consumptions_pilot_unit_cents_check;
ALTER TABLE maxinego_internal.billiards_consumptions_pilot ADD CONSTRAINT billiards_consumptions_unit_cents_range CHECK(unit_cents BETWEEN 0 AND 100000);

-- Solo productos reales del comercio para salas habilitadas, sin variantes/extras.
-- En Servicios, marcar explícitamente que el elemento es producto, no servicio.
-- El precio activo se calcula igual que productPricing(): oferta solo si válida y activa.
-- El catálogo de prueba original se conserva exclusivamente para el Laboratorio.
CREATE FUNCTION maxinego_internal.billiards_catalog_items(p_tenant uuid)
RETURNS TABLE(sku text,label text,unit_cents int)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT c.sku,c.label,c.unit_cents
 FROM maxinego_internal.billiards_test_items() c WHERE p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
 UNION ALL
 SELECT p.id::text,btrim(p.name)::text,v.cents::int
 FROM public.products p JOIN public.stores s ON s.id=p.tenant_id
 CROSS JOIN LATERAL (
  SELECT CASE WHEN p.attributes->'offer_active'='true'::jsonb
    AND jsonb_typeof(p.attributes->'offer_price')='number'
   THEN round((p.attributes->>'offer_price')::numeric*100) ELSE NULL END offer_cents,
   round(p.price*100) regular_cents
 ) q
 CROSS JOIN LATERAL (
   SELECT CASE WHEN q.offer_cents>0 AND q.offer_cents<q.regular_cents THEN q.offer_cents ELSE q.regular_cents END cents
 ) v
 WHERE p_tenant<>'87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND p.tenant_id=p_tenant
   AND p.status::text='activo' AND p.is_available IS TRUE
   AND char_length(btrim(p.name)) BETWEEN 1 AND 255
   AND v.cents BETWEEN 0 AND 100000
   AND (CASE WHEN s.store_type::text='servicios' THEN p.attributes->'is_service'='false'::jsonb ELSE p.attributes->'is_service' IS DISTINCT FROM 'true'::jsonb END) IS TRUE
   AND NOT EXISTS (
     SELECT 1 FROM unnest(ARRAY['modifiers','sizes','colors']::text[]) k
     WHERE p.attributes->k IS NOT NULL AND p.attributes->k NOT IN ('[]'::jsonb,'null'::jsonb)
   )
$$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_catalog_items(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Los comercios reales no quedan bloqueados de por vida al llegar a 250 registros.
-- La interfaz consulta el período máximo de informes (30 días, hora Bolivia), partidas
-- abiertas o saldos pendientes incluso anteriores. El historial persistido no se borra.
CREATE FUNCTION maxinego_internal.billiards_visible_sessions(p_tenant uuid,p_now timestamptz)
RETURNS SETOF maxinego_internal.billiards_sessions_pilot
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT s.* FROM maxinego_internal.billiards_sessions_pilot s
 CROSS JOIN LATERAL (SELECT (((p_now AT TIME ZONE 'America/La_Paz')::date-29)::timestamp AT TIME ZONE 'America/La_Paz') cutoff) x
 WHERE s.tenant_id=p_tenant AND (
    p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR s.closed_at IS NULL OR s.closed_at>=x.cutoff OR s.settled_at>=x.cutoff
    OR (s.settled_at IS NULL AND s.play_cents+s.items_cents>s.advance_cents)
 )
$$;
CREATE FUNCTION maxinego_internal.billiards_visible_reservations(p_tenant uuid,p_now timestamptz)
RETURNS SETOF maxinego_internal.billiards_reservations_pilot
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT r.* FROM maxinego_internal.billiards_reservations_pilot r
 CROSS JOIN LATERAL (SELECT (((p_now AT TIME ZONE 'America/La_Paz')::date-29)::timestamp AT TIME ZONE 'America/La_Paz') cutoff) x
 WHERE r.tenant_id=p_tenant AND (
   p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR r.starts_at>=x.cutoff OR r.deposit_verified_at>=x.cutoff
   OR r.ends_at>p_now
   OR EXISTS (SELECT 1 FROM maxinego_internal.billiards_visible_sessions(p_tenant,p_now) s WHERE s.reservation_id=r.id)
 )
$$;
REVOKE ALL ON FUNCTION maxinego_internal.billiards_visible_sessions(uuid,timestamptz),maxinego_internal.billiards_visible_reservations(uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION maxinego_internal.billiards_configuration_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); cfg maxinego_internal.billiards_config_pilot%ROWTYPE;
 room_no int; room_name text; rate int; enabled_value boolean; table_id uuid; changed int;
BEGIN
 IF actor IS NULL OR maxinego_internal.module_enabled_locked(p_tenant,'billar') IS NOT TRUE
   OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
   RAISE EXCEPTION 'Billar no autorizado' USING ERRCODE='42501';
 END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','init','save_schedule','add_table','update_table')
    OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';
 END IF;
 IF p_action='init' THEN
   IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirmá la inicialización' USING ERRCODE='22023'; END IF;
   -- Sin mesas ficticias precargadas; todos los días cerrados hasta configurar.
   INSERT INTO maxinego_internal.billiards_config_pilot(tenant_id,schedule,updated_by)
     SELECT p_tenant,jsonb_agg(jsonb_build_object('day',d,'enabled',false,'open',900,'close',1620) ORDER BY d),actor
     FROM generate_series(0,6) d ON CONFLICT(tenant_id) DO NOTHING;
 ELSIF p_action<>'read' THEN
   SELECT * INTO cfg FROM maxinego_internal.billiards_config_pilot WHERE tenant_id=p_tenant FOR UPDATE;
   IF cfg.tenant_id IS NULL OR p_input->>'revision' IS DISTINCT FROM cfg.revision::text THEN
     RAISE EXCEPTION 'Configuración cambió; actualizá antes de guardar' USING ERRCODE='40001';
   END IF;
   IF p_action='save_schedule' THEN
     IF maxinego_internal.billiards_week_valid(p_input->'schedule') IS NOT TRUE THEN RAISE EXCEPTION 'Horario semanal inválido o solapado' USING ERRCODE='22023'; END IF;
     UPDATE maxinego_internal.billiards_config_pilot SET schedule=p_input->'schedule' WHERE tenant_id=p_tenant;
   ELSE
     IF jsonb_typeof(p_input->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(p_input->'rate_cents') IS DISTINCT FROM 'number'
        OR coalesce(p_input->>'rate_cents','') !~ '^[0-9]{1,6}$'
        OR jsonb_typeof(p_input->'enabled') IS DISTINCT FROM 'boolean' THEN
       RAISE EXCEPTION 'Datos de mesa inválidos' USING ERRCODE='22023';
     END IF;
     room_name:=btrim(p_input->>'name'); rate:=(p_input->>'rate_cents')::int; enabled_value:=(p_input->>'enabled')::boolean;
     IF char_length(room_name) NOT BETWEEN 2 AND 40 OR room_name ~ '[[:cntrl:]]' OR rate NOT BETWEEN 100 AND 100000 THEN
       RAISE EXCEPTION 'Nombre o tarifa inválidos' USING ERRCODE='22023';
     END IF;
     IF p_action='add_table' THEN
       SELECT coalesce(max(table_no),0)+1 INTO room_no FROM maxinego_internal.billiards_tables_pilot WHERE tenant_id=p_tenant;
       IF room_no>12 THEN RAISE EXCEPTION 'Máximo 12 mesas por comercio' USING ERRCODE='22023'; END IF;
       INSERT INTO maxinego_internal.billiards_tables_pilot(tenant_id,table_no,name,rate_cents,enabled,updated_by)
         VALUES(p_tenant,room_no,room_name,rate,enabled_value,actor);
     ELSE
       IF jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Mesa inválida' USING ERRCODE='22023'; END IF;
       table_id:=(p_input->>'id')::uuid;
       UPDATE maxinego_internal.billiards_tables_pilot SET name=room_name,rate_cents=rate,enabled=enabled_value,updated_by=actor,updated_at=now()
         WHERE tenant_id=p_tenant AND id=table_id;
       GET DIAGNOSTICS changed=ROW_COUNT;
       IF changed<>1 THEN RAISE EXCEPTION 'Mesa inexistente' USING ERRCODE='22023'; END IF;
     END IF;
   END IF;
   UPDATE maxinego_internal.billiards_config_pilot SET revision=gen_random_uuid(),updated_at=now(),updated_by=actor WHERE tenant_id=p_tenant;
 END IF;
 -- Un solo snapshot de configuración, sin identidad de los operadores.
 RETURN COALESCE((SELECT jsonb_build_object('config',jsonb_build_object('schedule',c.schedule,'revision',c.revision,'updated_at',c.updated_at),
    'tables',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'table_no',t.table_no,'name',t.name,'rate_cents',t.rate_cents,'enabled',t.enabled) ORDER BY t.table_no)
      FROM maxinego_internal.billiards_tables_pilot t WHERE t.tenant_id=c.tenant_id),'[]'::jsonb))
   FROM maxinego_internal.billiards_config_pilot c WHERE c.tenant_id=p_tenant),jsonb_build_object('config',NULL,'tables','[]'::jsonb));
END;
$fn$;

CREATE OR REPLACE FUNCTION maxinego_internal.billiards_session_snapshot(p_tenant uuid,p_schedule jsonb,p_revision uuid,p_now timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('now',p_now,'config_revision',p_revision,'closing',maxinego_internal.billiards_room_close(p_schedule,p_now),
 'catalog',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.sku) FROM maxinego_internal.billiards_catalog_items(p_tenant) i),'[]'::jsonb),
 'tables',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'enabled',t.enabled,'rate_cents',t.rate_cents,
 'free_until',least(maxinego_internal.billiards_room_close(p_schedule,p_now),maxinego_internal.billiards_next_block(p_tenant,t.id,p_now,NULL)),
 'arrived',(SELECT jsonb_build_object('id',r.id,'revision',r.revision,'rate_cents',r.rate_cents,'ends_at',r.ends_at) FROM maxinego_internal.billiards_reservations_pilot r WHERE r.tenant_id=p_tenant AND r.table_id=t.id AND r.status='arrived' AND r.starts_at<=p_now AND r.ends_at>p_now AND NOT EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot y WHERE y.tenant_id=p_tenant AND y.reservation_id=r.id) ORDER BY r.starts_at LIMIT 1)
 ) ORDER BY t.table_no) FROM maxinego_internal.billiards_tables_pilot t WHERE t.tenant_id=p_tenant),'[]'::jsonb),
 'sessions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'revision',s.revision,'table_id',s.table_id,'table_name',s.table_name,'mode',s.mode,'rate_cents',s.rate_cents,'advance_cents',s.advance_cents,'started_at',s.started_at,'limit_at',s.limit_at,'ended_at',s.ended_at,'closed_at',s.closed_at,'settled_at',s.settled_at,
 'play_cents',coalesce(s.play_cents,maxinego_internal.billiards_play_cents(s.rate_cents,s.started_at,least(p_now,s.limit_at))),
 'items_cents',coalesce(s.items_cents,i.total),'items',i.lines
 ) ORDER BY s.started_at DESC,s.id) FROM maxinego_internal.billiards_visible_sessions(p_tenant,p_now) s
 CROSS JOIN LATERAL (SELECT coalesce(sum(c.unit_cents*c.quantity),0)::int AS total,coalesce(jsonb_agg(jsonb_build_object('id',c.id,'sku',c.sku,'label',c.label,'unit_cents',c.unit_cents,'quantity',c.quantity) ORDER BY c.added_at,c.id),'[]'::jsonb) AS lines FROM maxinego_internal.billiards_consumptions_pilot c WHERE c.tenant_id=s.tenant_id AND c.session_id=s.id) i WHERE s.tenant_id=p_tenant),'[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION maxinego_internal.billiards_session_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 actor uuid:=auth.uid(); cfg maxinego_internal.billiards_config_pilot%ROWTYPE; tbl maxinego_internal.billiards_tables_pilot%ROWTYPE;
 s maxinego_internal.billiards_sessions_pilot%ROWTYPE; r maxinego_internal.billiards_reservations_pilot%ROWTYPE;
 item maxinego_internal.billiards_consumptions_pilot%ROWTYPE; product record;
 v_now timestamptz; closing timestamptz; cutoff timestamptz; finished timestamptz; next_block timestamptz;
 req uuid; ref uuid; item_id uuid; game_mode text; amount int; subtotal int; qty int;
 response jsonb;
BEGIN
 IF actor IS NULL OR maxinego_internal.module_enabled_locked(p_tenant,'billar') IS NOT TRUE
 OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Billar no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','start','extend','consume','close','settle') OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Operación inválida' USING ERRCODE='22023'; END IF;
 SELECT * INTO cfg FROM maxinego_internal.billiards_config_pilot WHERE tenant_id=p_tenant FOR UPDATE;
 IF cfg.tenant_id IS NULL THEN RAISE EXCEPTION 'Inicializá Billar primero' USING ERRCODE='22023'; END IF;
 v_now:=clock_timestamp(); closing:=maxinego_internal.billiards_room_close(cfg.schedule,v_now);
 IF p_action<>'read' THEN
  IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Confirmá la operación' USING ERRCODE='22023'; END IF;
  req:=(p_input->>'id')::uuid;
  SELECT * INTO s FROM maxinego_internal.billiards_sessions_pilot WHERE tenant_id=p_tenant AND id=req;
  IF p_action='start' THEN
   game_mode:=p_input->>'mode'; ref:=(p_input->>'reservation_id')::uuid;
   IF game_mode IS NULL OR game_mode NOT IN ('free','reserved') OR (game_mode='reserved') IS DISTINCT FROM (ref IS NOT NULL) THEN RAISE EXCEPTION 'Modo inválido' USING ERRCODE='22023'; END IF;
   IF s.id IS NOT NULL THEN
    IF s.table_id IS DISTINCT FROM (p_input->>'table_id')::uuid OR s.mode<>game_mode OR s.reservation_id IS DISTINCT FROM ref THEN RAISE EXCEPTION 'Referencia ya usada' USING ERRCODE='22023'; END IF;
   ELSE
    SELECT * INTO tbl FROM maxinego_internal.billiards_tables_pilot WHERE tenant_id=p_tenant AND id=(p_input->>'table_id')::uuid AND enabled;
    IF tbl.id IS NULL OR closing IS NULL OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot z WHERE z.tenant_id=p_tenant AND z.table_id=tbl.id AND z.closed_at IS NULL) THEN RAISE EXCEPTION 'Mesa no disponible' USING ERRCODE='40001'; END IF;
    IF p_input->>'config_revision' IS DISTINCT FROM cfg.revision::text THEN RAISE EXCEPTION 'Configuración cambió; actualizá' USING ERRCODE='40001'; END IF;
    next_block:=maxinego_internal.billiards_next_block(p_tenant,tbl.id,v_now,ref);
    cutoff:=least(closing,next_block); amount:=tbl.rate_cents;
    IF game_mode='reserved' THEN
     SELECT * INTO r FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant AND id=ref AND table_id=tbl.id AND status='arrived' AND ends_at>v_now AND starts_at<=v_now;
     IF r.id IS NULL OR p_input->>'reservation_revision' IS DISTINCT FROM r.revision::text OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot z WHERE z.tenant_id=p_tenant AND z.reservation_id=ref) THEN RAISE EXCEPTION 'Reserva no disponible' USING ERRCODE='40001'; END IF;
     cutoff:=least(cutoff,r.ends_at);amount:=r.rate_cents;
    END IF;
    IF cutoff<=v_now OR p_input->'rate_cents' IS DISTINCT FROM to_jsonb(amount) THEN RAISE EXCEPTION 'Disponibilidad o tarifa cambió' USING ERRCODE='40001'; END IF;
    IF p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND (SELECT count(*) FROM maxinego_internal.billiards_sessions_pilot WHERE tenant_id=p_tenant)>=250 THEN RAISE EXCEPTION 'Límite de partidas del piloto' USING ERRCODE='22023'; END IF;
    INSERT INTO maxinego_internal.billiards_sessions_pilot(tenant_id,id,table_id,table_name,reservation_id,mode,rate_cents,advance_cents,started_at,limit_at,created_by,updated_by)
    VALUES(p_tenant,req,tbl.id,tbl.name,ref,game_mode,amount,CASE WHEN game_mode='reserved' THEN amount ELSE 0 END,v_now,cutoff,actor,actor);
   END IF;
  ELSE
   IF s.id IS NULL THEN RAISE EXCEPTION 'Partida no existe' USING ERRCODE='22023'; END IF;
   IF p_action='consume' THEN
    IF jsonb_typeof(p_input->'item_id') IS DISTINCT FROM 'string' OR jsonb_typeof(p_input->'quantity') IS DISTINCT FROM 'number' OR coalesce(p_input->>'quantity','') !~ '^([1-9]|1[0-9]|20)$' THEN RAISE EXCEPTION 'Consumo inválido' USING ERRCODE='22023'; END IF;
    item_id:=(p_input->>'item_id')::uuid; qty:=(p_input->>'quantity')::int;
    SELECT * INTO item FROM maxinego_internal.billiards_consumptions_pilot WHERE tenant_id=p_tenant AND session_id=s.id AND id=item_id;
    IF item.id IS NOT NULL THEN
     IF item.sku IS DISTINCT FROM p_input->>'sku' OR item.quantity<>qty OR (p_tenant<>'87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND p_input->'unit_cents' IS DISTINCT FROM to_jsonb(item.unit_cents)) THEN RAISE EXCEPTION 'Referencia ya usada' USING ERRCODE='22023'; END IF;
     RETURN maxinego_internal.billiards_session_snapshot(p_tenant,cfg.schedule,cfg.revision,v_now);
    END IF;
   END IF;
   IF p_input->>'revision' IS DISTINCT FROM s.revision::text THEN RAISE EXCEPTION 'Partida cambió; actualizá' USING ERRCODE='40001'; END IF;
   IF p_action='settle' AND s.closed_at IS NOT NULL AND s.settled_at IS NULL AND greatest(0,s.play_cents+s.items_cents-s.advance_cents)>0 THEN
    UPDATE maxinego_internal.billiards_sessions_pilot SET settled_at=v_now,revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSIF s.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Partida cerrada' USING ERRCODE='22023';
   ELSIF p_action='extend' AND s.mode='reserved' AND v_now<s.limit_at THEN
    cutoff:=s.limit_at+interval '15 minutes';
    next_block:=maxinego_internal.billiards_next_block(p_tenant,s.table_id,v_now,s.reservation_id);
    IF closing IS NULL OR cutoff>closing OR (next_block IS NOT NULL AND cutoff>next_block) OR cutoff>s.started_at+interval '24 hours' THEN RAISE EXCEPTION 'La extension invade otro turno o cierre' USING ERRCODE='40001'; END IF;
    UPDATE maxinego_internal.billiards_sessions_pilot SET limit_at=cutoff,revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSIF p_action='consume' AND v_now<s.limit_at THEN
    SELECT * INTO product FROM maxinego_internal.billiards_catalog_items(p_tenant) WHERE sku=p_input->>'sku';
    IF product.sku IS NULL OR (SELECT count(*) FROM maxinego_internal.billiards_consumptions_pilot WHERE tenant_id=p_tenant AND session_id=s.id)>=100 THEN RAISE EXCEPTION 'Consumo no válido o límite alcanzado' USING ERRCODE='22023'; END IF;
    IF p_tenant<>'87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND p_input->'unit_cents' IS DISTINCT FROM to_jsonb(product.unit_cents) THEN RAISE EXCEPTION 'Precio del catálogo cambió; actualizá antes de registrar' USING ERRCODE='40001'; END IF;
    INSERT INTO maxinego_internal.billiards_consumptions_pilot VALUES(p_tenant,s.id,item_id,product.sku,product.label,product.unit_cents,qty,v_now,actor);
    UPDATE maxinego_internal.billiards_sessions_pilot SET revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSIF p_action='close' THEN
    finished:=least(v_now,s.limit_at);
    SELECT coalesce(sum(unit_cents*quantity),0)::int INTO subtotal FROM maxinego_internal.billiards_consumptions_pilot WHERE tenant_id=p_tenant AND session_id=s.id;
    amount:=maxinego_internal.billiards_play_cents(s.rate_cents,s.started_at,finished);
    UPDATE maxinego_internal.billiards_sessions_pilot SET ended_at=finished,closed_at=v_now,play_cents=amount,items_cents=subtotal,revision=gen_random_uuid(),updated_by=actor WHERE tenant_id=p_tenant AND id=s.id;
   ELSE RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023'; END IF;
  END IF;
 END IF;
 RETURN maxinego_internal.billiards_session_snapshot(p_tenant,cfg.schedule,cfg.revision,v_now);
END; $fn$;

CREATE OR REPLACE FUNCTION maxinego_internal.billiards_reservation_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 actor uuid:=auth.uid(); cfg maxinego_internal.billiards_config_pilot%ROWTYPE; tbl maxinego_internal.billiards_tables_pilot%ROWTYPE;
 row_lock maxinego_internal.billiards_reservations_pilot%ROWTYPE;
 v_now timestamptz; today date; night_day date; day_cfg jsonb; duration int; start_min int; src text; req uuid;
 v_start timestamptz; v_end timestamptz; effective text; response jsonb; slots jsonb:='[]'::jsonb;
 min_start timestamptz; opening int; closing int; is_open boolean;
BEGIN
 IF actor IS NULL OR maxinego_internal.module_enabled_locked(p_tenant,'billar') IS NOT TRUE
 OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN RAISE EXCEPTION 'Billar no autorizado' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','slots','create','receipt','verify','arrive','reject','cancel')
 OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';END IF;
 -- Serializa también con modificaciones de 4A. La hora se lee después del bloqueo.
 SELECT * INTO cfg FROM maxinego_internal.billiards_config_pilot WHERE tenant_id=p_tenant FOR UPDATE;
 IF cfg.tenant_id IS NULL THEN RAISE EXCEPTION 'Inicializá Billar primero' USING ERRCODE='22023'; END IF;
 v_now:=clock_timestamp();today:=(v_now AT TIME ZONE 'America/La_Paz')::date;
 IF p_action IN ('slots','create') THEN
   IF coalesce(p_input->>'night','') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce(p_input->>'duration','') NOT IN ('60','90','120')
    OR jsonb_typeof(p_input->'duration') IS DISTINCT FROM 'number'
    OR (p_input->>'source') IS NULL OR (p_input->>'source') NOT IN ('online','manual') THEN
    RAISE EXCEPTION 'Fecha, duración o canal inválido' USING ERRCODE='22023'; END IF;
   -- La reserva pública no forma parte de esta versión. En comercios reales, recepción.
   IF p_tenant<>'87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND p_input->>'source'<>'manual' THEN
     RAISE EXCEPTION 'Solo reservas desde recepción' USING ERRCODE='42501';
   END IF;
   night_day:=(p_input->>'night')::date; duration:=(p_input->>'duration')::int; src:=p_input->>'source';
   IF night_day<today-1 OR night_day>today+7 THEN RAISE EXCEPTION 'Elegí una noche entre ayer y los próximos siete días' USING ERRCODE='22023'; END IF;
   SELECT * INTO tbl FROM maxinego_internal.billiards_tables_pilot WHERE tenant_id=p_tenant AND id=(p_input->>'table_id')::uuid AND enabled;
   IF tbl.id IS NULL THEN RAISE EXCEPTION 'Mesa no habilitada' USING ERRCODE='22023'; END IF;
   day_cfg:=cfg.schedule->(extract(isodow from night_day)::int-1);
   opening:=(day_cfg->>'open')::int;closing:=(day_cfg->>'close')::int;is_open:=(day_cfg->>'enabled')::boolean;
   min_start:=v_now+CASE WHEN src='online' THEN interval '30 minutes' ELSE interval '0 minutes' END;
   IF p_action='slots' AND is_open THEN
     SELECT coalesce(jsonb_agg(jsonb_build_object('start_minute',x.minute,'starts_at',x.start_at,'ends_at',x.end_at,'available',
       x.start_at>=min_start AND NOT maxinego_internal.billiards_game_overlap(p_tenant,tbl.id,x.start_at,x.end_at) AND NOT EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
        WHERE r.tenant_id=p_tenant AND r.table_id=tbl.id AND r.starts_at<x.end_at AND r.ends_at>x.start_at
          AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now) IN ('pending','confirmed','arrived') AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id))) ORDER BY x.minute),'[]'::jsonb)
     INTO slots FROM (
      SELECT m AS minute,(night_day+make_interval(mins=>m)) AT TIME ZONE 'America/La_Paz' start_at,
          (night_day+make_interval(mins=>m+duration)) AT TIME ZONE 'America/La_Paz' end_at
      FROM generate_series(opening,closing-duration,15) m
     ) x;
   ELSIF p_action='create' THEN
     IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(p_input->'start_minute') IS DISTINCT FROM 'number'
      OR coalesce(p_input->>'start_minute','') !~ '^[0-9]{1,4}$' OR jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Confirmá la reserva' USING ERRCODE='22023'; END IF;
     IF p_tenant<>'87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND p_input->'deposit_verified' IS DISTINCT FROM 'true'::jsonb THEN
       RAISE EXCEPTION 'Confirmá haber verificado el anticipo de una hora' USING ERRCODE='22023';
     END IF;
     req:=(p_input->>'id')::uuid;start_min:=(p_input->>'start_minute')::int;
     SELECT * INTO row_lock FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant AND id=req;
     IF row_lock.id IS NOT NULL THEN
       IF row_lock.table_id<>tbl.id OR row_lock.night<>night_day OR row_lock.start_minute<>start_min OR row_lock.duration_minutes<>duration OR row_lock.source<>src THEN
         RAISE EXCEPTION 'Referencia ya utilizada para otro turno' USING ERRCODE='22023'; END IF;
     ELSE
       IF p_input->>'config_revision' IS DISTINCT FROM cfg.revision::text OR p_input->'rate_cents' IS DISTINCT FROM to_jsonb(tbl.rate_cents) THEN RAISE EXCEPTION 'Tarifa u horario cambió; consultá otra vez' USING ERRCODE='40001'; END IF;
       IF NOT is_open OR start_min<opening OR start_min+duration>closing OR start_min%15<>0 THEN RAISE EXCEPTION 'Turno fuera del horario' USING ERRCODE='22023'; END IF;
       v_start:=(night_day+make_interval(mins=>start_min)) AT TIME ZONE 'America/La_Paz';v_end:=v_start+make_interval(mins=>duration);
       IF v_start<min_start OR maxinego_internal.billiards_game_overlap(p_tenant,tbl.id,v_start,v_end) OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r
        WHERE r.tenant_id=p_tenant AND r.table_id=tbl.id AND r.starts_at<v_end AND r.ends_at>v_start
          AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now) IN ('pending','confirmed','arrived') AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id)) THEN
         RAISE EXCEPTION 'Turno ya no disponible' USING ERRCODE='40001'; END IF;
       IF p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND (SELECT count(*) FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant)>=250 THEN RAISE EXCEPTION 'Límite del piloto alcanzado' USING ERRCODE='22023';END IF;
       INSERT INTO maxinego_internal.billiards_reservations_pilot(tenant_id,id,table_id,table_name,night,start_minute,duration_minutes,starts_at,ends_at,rate_cents,quoted_cents,source,status,created_at,payment_due_at,arrival_due_at,receipt_at,deposit_verified_at,created_by,updated_by,updated_at)
        VALUES(p_tenant,req,tbl.id,tbl.name,night_day,start_min,duration,v_start,v_end,tbl.rate_cents,round(tbl.rate_cents*duration/60.0)::int,src,CASE WHEN src='manual' THEN 'confirmed' ELSE 'pending' END,
          v_now,v_now+interval '30 minutes',v_start+interval '30 minutes',CASE WHEN src='manual' THEN v_now ELSE NULL END,CASE WHEN src='manual' THEN v_now ELSE NULL END,actor,actor,v_now);
     END IF;
   END IF;
 ELSIF p_action<>'read' THEN
   IF jsonb_typeof(p_input->'id') IS DISTINCT FROM 'string' OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirmá la operación' USING ERRCODE='22023'; END IF;
   SELECT * INTO row_lock FROM maxinego_internal.billiards_reservations_pilot WHERE tenant_id=p_tenant AND id=(p_input->>'id')::uuid;
   IF row_lock.id IS NULL OR p_input->>'revision' IS DISTINCT FROM row_lock.revision::text THEN RAISE EXCEPTION 'Reserva cambió; actualizá' USING ERRCODE='40001'; END IF;
   IF p_tenant<>'87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND row_lock.source<>'manual' THEN RAISE EXCEPTION 'Canal no autorizado' USING ERRCODE='42501'; END IF;
   effective:=maxinego_internal.billiards_reservation_effective(row_lock.status,row_lock.payment_due_at,row_lock.arrival_due_at,v_now);
   IF p_action='receipt' AND effective='pending' AND row_lock.receipt_at IS NULL THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET receipt_at=v_now WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='verify' AND effective='pending' AND row_lock.receipt_at IS NOT NULL THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET deposit_verified_at=v_now,status='confirmed' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='arrive' AND effective='confirmed' AND v_now>=row_lock.starts_at THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET arrived_at=v_now,status='arrived' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='reject' AND effective='pending' THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET status='rejected' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSIF p_action='cancel' AND effective='confirmed' THEN
     UPDATE maxinego_internal.billiards_reservations_pilot SET status='cancelled' WHERE tenant_id=p_tenant AND id=row_lock.id;
   ELSE RAISE EXCEPTION 'Operación no disponible para el estado actual' USING ERRCODE='22023'; END IF;
   UPDATE maxinego_internal.billiards_reservations_pilot SET revision=gen_random_uuid(),updated_at=v_now,updated_by=actor WHERE tenant_id=p_tenant AND id=row_lock.id;
 END IF;
 -- Los nombres y montos históricos se congelan; nunca se envía identidad de operador.
 SELECT jsonb_build_object('now',v_now,'today',today,'config_revision',cfg.revision,
 'tables',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'rate_cents',t.rate_cents,'enabled',t.enabled) ORDER BY t.table_no) FROM maxinego_internal.billiards_tables_pilot t WHERE t.tenant_id=p_tenant),'[]'::jsonb),
 'reservations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'revision',r.revision,'table_id',r.table_id,'table_name',r.table_name,'night',r.night,'start_minute',r.start_minute,'duration',r.duration_minutes,'starts_at',r.starts_at,'ends_at',r.ends_at,'rate_cents',r.rate_cents,'quoted_cents',r.quoted_cents,'source',r.source,'status',maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,v_now),'created_at',r.created_at,'payment_due_at',r.payment_due_at,'arrival_due_at',r.arrival_due_at,'receipt_at',r.receipt_at,'deposit_verified_at',r.deposit_verified_at,'arrived_at',r.arrived_at,'game_closed',maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id)) ORDER BY r.starts_at,r.id) FROM maxinego_internal.billiards_visible_reservations(p_tenant,v_now) r),'[]'::jsonb),
 'slots',slots) INTO response;
 RETURN response;
END; $fn$;
-- END BILLAR RELEASE

-- BEGIN REFERRAL RELEASE
-- Referidos comercial: tablas y RPC independientes del piloto. No se importan
-- solicitudes, créditos, invitaciones ni recompensas de Laboratorio.
SET LOCAL lock_timeout = '3s';

CREATE TABLE maxinego_internal.referral_live_invitations (
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
 code text NOT NULL UNIQUE CHECK (code ~ '^MXN-[0-9a-f]{32}$'),
 issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 issued_by uuid NOT NULL,
 CHECK(tenant_id <> '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid)
);
CREATE TABLE maxinego_internal.referral_live_reconciliations (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.referral_live_invitations(tenant_id) ON DELETE CASCADE,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 recorded_by uuid NOT NULL,
 PRIMARY KEY(tenant_id,id)
);
CREATE TABLE maxinego_internal.referral_live_attributions (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.referral_live_invitations(tenant_id) ON DELETE CASCADE,
 referred_tenant uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
 payment_id uuid NOT NULL UNIQUE REFERENCES public.subscription_payments(id) ON DELETE CASCADE,
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 verified_by uuid NOT NULL,
 reconciliation_id uuid,
 FOREIGN KEY(tenant_id,reconciliation_id) REFERENCES maxinego_internal.referral_live_reconciliations(tenant_id,id) ON DELETE CASCADE,
 CHECK(tenant_id <> referred_tenant AND referred_tenant <> '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid)
);
CREATE INDEX referral_live_attributions_owner_idx ON maxinego_internal.referral_live_attributions(tenant_id,verified_at,referred_tenant);
ALTER TABLE maxinego_internal.referral_live_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.referral_live_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.referral_live_reconciliations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.referral_live_invitations,maxinego_internal.referral_live_attributions,maxinego_internal.referral_live_reconciliations FROM PUBLIC,anon,authenticated,service_role;

-- Informe de comercio: solo sus contadores; nunca identifica ni revela los pagos
-- o los datos de contacto de otro comercio. El enlace no autentica a nadie.
CREATE FUNCTION maxinego_internal.referral_live(p_tenant uuid,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); invite maxinego_internal.referral_live_invitations%ROWTYPE;
BEGIN
 IF actor IS NULL OR p_tenant IS NULL OR p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
  OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE
  OR (CASE WHEN p_action='issue' THEN maxinego_internal.module_enabled_locked(p_tenant,'referidos') ELSE maxinego_internal.module_enabled(p_tenant,'referidos') END) IS NOT TRUE THEN
  RAISE EXCEPTION 'Referidos no autorizado' USING ERRCODE='42501';
 END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','issue') THEN RAISE EXCEPTION 'Operación no válida' USING ERRCODE='22023'; END IF;
 IF p_action='issue' THEN
  INSERT INTO maxinego_internal.referral_live_invitations(tenant_id,code,issued_by)
  VALUES(p_tenant,'MXN-'||replace(gen_random_uuid()::text,'-',''),actor) ON CONFLICT(tenant_id) DO NOTHING;
 END IF;
 SELECT * INTO invite FROM maxinego_internal.referral_live_invitations WHERE tenant_id=p_tenant;
 RETURN jsonb_build_object('invitation',CASE WHEN invite.tenant_id IS NULL THEN NULL ELSE jsonb_build_object('code',invite.code,'issued_at',invite.issued_at) END,
 'verified_count',(SELECT count(*) FROM maxinego_internal.referral_live_attributions WHERE tenant_id=p_tenant),
 'unused_count',(SELECT count(*) FROM maxinego_internal.referral_live_attributions WHERE tenant_id=p_tenant AND reconciliation_id IS NULL),
 'reconciled_groups',(SELECT count(*) FROM maxinego_internal.referral_live_reconciliations WHERE tenant_id=p_tenant));
END; $fn$;

-- Solo SuperAdmin registra una conversión después de comprobar el código en el
-- alta comercial, el comercio activo y su PRIMER pago real verificado.
-- La atribución no cambia suscripción, periodo, plan, importe ni fecha de pago.
CREATE FUNCTION maxinego_internal.referral_live_admin(p_code text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid:=auth.uid(); invite maxinego_internal.referral_live_invitations%ROWTYPE;
 referred public.stores%ROWTYPE; payment public.subscription_payments%ROWTYPE; target_tenant uuid;
 existing_tenant uuid; candidate uuid[]; reconciliation uuid; changed integer;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN
  RAISE EXCEPTION 'Solo SuperAdmin puede gestionar referidos comerciales' USING ERRCODE='42501';
 END IF;
 IF p_code IS NULL OR p_code !~ '^MXN-[0-9a-f]{32}$' OR p_action IS NULL OR p_action NOT IN ('read','attribute','reconcile')
 OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Solicitud no válida' USING ERRCODE='22023'; END IF;
 SELECT * INTO invite FROM maxinego_internal.referral_live_invitations WHERE code=p_code;
 IF invite.tenant_id IS NULL THEN RAISE EXCEPTION 'Invitación comercial inexistente' USING ERRCODE='22023'; END IF;
 IF p_action<>'read' THEN
  IF maxinego_internal.module_enabled_locked(invite.tenant_id,'referidos') IS NOT TRUE THEN
   RAISE EXCEPTION 'Módulo deshabilitado' USING ERRCODE='42501';
  END IF;
  -- Entitlement primero; invitación después, en el mismo orden que las altas.
  SELECT * INTO invite FROM maxinego_internal.referral_live_invitations WHERE code=p_code FOR UPDATE;
  IF invite.tenant_id IS NULL THEN RAISE EXCEPTION 'Invitación comercial inexistente' USING ERRCODE='22023'; END IF;
  IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirmación requerida' USING ERRCODE='22023'; END IF;
  IF p_action='attribute' THEN
   target_tenant:=(p_input->>'referred_tenant')::uuid;
   -- Rechazar el mismo comercio antes de bloquear stores. El interruptor toma
   -- primero la fila de stores y después el entitlement: no invertir su orden.
   IF target_tenant IS NULL OR target_tenant=invite.tenant_id OR target_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
     THEN RAISE EXCEPTION 'Alta nueva, real y activa requerida' USING ERRCODE='22023'; END IF;
   -- Descartar altas antiguas antes de tomar bloqueos, también para evitar
   -- inversiones de orden en referidos recíprocos. Revalidar bajo bloqueo.
   SELECT * INTO referred FROM public.stores WHERE id=target_tenant;
   IF referred.id IS NULL OR referred.status::text<>'activo' OR referred.plan_id NOT IN ('basic','pro') OR referred.created_at<invite.issued_at
     THEN RAISE EXCEPTION 'Alta nueva, real y activa requerida' USING ERRCODE='22023'; END IF;
   SELECT * INTO referred FROM public.stores WHERE id=target_tenant FOR UPDATE;
   IF referred.id IS NULL OR referred.status::text<>'activo' OR referred.plan_id NOT IN ('basic','pro') OR referred.created_at<invite.issued_at
     THEN RAISE EXCEPTION 'Alta nueva, real y activa requerida' USING ERRCODE='22023'; END IF;
   -- Si comparten administrador vigente no se considera una captación externa.
   IF EXISTS(SELECT 1 FROM public.store_users a JOIN public.store_users b ON a.user_id=b.user_id
      WHERE a.tenant_id=invite.tenant_id AND b.tenant_id=referred.id
      AND a.role::text='admin' AND b.role::text='admin' AND a.is_active AND b.is_active) THEN
      RAISE EXCEPTION 'No se admite autorreferido' USING ERRCODE='22023';
   END IF;
   SELECT a.tenant_id INTO existing_tenant FROM maxinego_internal.referral_live_attributions a WHERE a.referred_tenant=referred.id;
   IF existing_tenant IS NOT NULL AND existing_tenant<>invite.tenant_id THEN RAISE EXCEPTION 'El alta ya fue atribuida' USING ERRCODE='23505'; END IF;
   IF existing_tenant IS NULL THEN
    SELECT * INTO payment FROM public.subscription_payments
     WHERE tenant_id=referred.id AND status='verified' AND bank_confirmed
     ORDER BY reviewed_at,id LIMIT 1 FOR UPDATE;
    IF payment.id IS NULL OR payment.plan_id NOT IN ('basic','pro') OR payment.amount<=0 OR payment.reviewed_at IS NULL
       OR payment.reviewed_at<invite.issued_at OR payment.paid_on<(invite.issued_at AT TIME ZONE 'America/La_Paz')::date
       THEN RAISE EXCEPTION 'No existe un primer pago real verificado para el alta' USING ERRCODE='22023'; END IF;
    INSERT INTO maxinego_internal.referral_live_attributions(tenant_id,referred_tenant,payment_id,verified_by)
      VALUES(invite.tenant_id,referred.id,payment.id,actor);
   END IF;
  ELSE
   -- Registro de conciliación administrativa, no emisión de un crédito financiero.
   -- El operador afirma haber revisado y resuelto el beneficio manualmente.
   IF jsonb_typeof(p_input->'sources') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'sources')<>3
      THEN RAISE EXCEPTION 'Se requieren tres fuentes' USING ERRCODE='22023'; END IF;
   SELECT array_agg(x.referred_tenant ORDER BY x.verified_at,x.referred_tenant) INTO candidate
     FROM (SELECT a.referred_tenant,a.verified_at FROM maxinego_internal.referral_live_attributions a
       JOIN public.subscription_payments p ON p.id=a.payment_id AND p.tenant_id=a.referred_tenant
       WHERE a.tenant_id=invite.tenant_id AND a.reconciliation_id IS NULL AND p.status='verified' AND p.bank_confirmed
       ORDER BY a.verified_at,a.referred_tenant LIMIT 3) x;
   IF cardinality(candidate) IS DISTINCT FROM 3 OR to_jsonb(candidate) IS DISTINCT FROM p_input->'sources' THEN
     RAISE EXCEPTION 'Grupo modificado o incompleto; actualizá' USING ERRCODE='40001';
   END IF;
   INSERT INTO maxinego_internal.referral_live_reconciliations(tenant_id,recorded_by)
     VALUES(invite.tenant_id,actor) RETURNING id INTO reconciliation;
   UPDATE maxinego_internal.referral_live_attributions SET reconciliation_id=reconciliation WHERE tenant_id=invite.tenant_id AND referred_tenant=ANY(candidate) AND reconciliation_id IS NULL;
   GET DIAGNOSTICS changed = ROW_COUNT;
   IF changed <> 3 THEN RAISE EXCEPTION 'Conciliación no confirmada' USING ERRCODE='40001'; END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object(
  'code',invite.code,
  'referrer_name',(SELECT name FROM public.stores WHERE id=invite.tenant_id),
  'enabled',maxinego_internal.module_enabled(invite.tenant_id,'referidos'),
  'verified_count',(SELECT count(*) FROM maxinego_internal.referral_live_attributions WHERE tenant_id=invite.tenant_id),
  'unused_count',(SELECT count(*) FROM maxinego_internal.referral_live_attributions WHERE tenant_id=invite.tenant_id AND reconciliation_id IS NULL),
  'reconciled_groups',(SELECT count(*) FROM maxinego_internal.referral_live_reconciliations WHERE tenant_id=invite.tenant_id),
  'next_group',coalesce((SELECT jsonb_agg(x.referred_tenant ORDER BY x.verified_at,x.referred_tenant)
      FROM (SELECT a.referred_tenant,a.verified_at FROM maxinego_internal.referral_live_attributions a
       JOIN public.subscription_payments p ON p.id=a.payment_id AND p.tenant_id=a.referred_tenant
       WHERE a.tenant_id=invite.tenant_id AND a.reconciliation_id IS NULL AND p.status='verified' AND p.bank_confirmed
       ORDER BY a.verified_at,a.referred_tenant LIMIT 3) x),'[]'::jsonb),
  'recent',coalesce((SELECT jsonb_agg(jsonb_build_object('name',x.name,'verified_at',x.verified_at,'reconciled',x.reconciliation_id IS NOT NULL) ORDER BY x.verified_at DESC,x.referred_tenant)
     FROM(SELECT s.name,a.verified_at,a.referred_tenant,a.reconciliation_id FROM maxinego_internal.referral_live_attributions a JOIN public.stores s ON s.id=a.referred_tenant
       WHERE a.tenant_id=invite.tenant_id ORDER BY a.verified_at DESC,a.referred_tenant LIMIT 50)x),'[]'::jsonb));
END; $fn$;

CREATE FUNCTION public.referral_live(p_tenant uuid,p_action text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.referral_live(p_tenant,p_action); $$;
CREATE FUNCTION public.referral_live_admin(p_code text,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.referral_live_admin(p_code,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.referral_live(uuid,text),maxinego_internal.referral_live(uuid,text),public.referral_live_admin(text,text,jsonb),maxinego_internal.referral_live_admin(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.referral_live(uuid,text),maxinego_internal.referral_live(uuid,text),public.referral_live_admin(text,text,jsonb),maxinego_internal.referral_live_admin(text,text,jsonb) TO authenticated;
-- END REFERRAL RELEASE

-- BEGIN TOGGLE RELEASE
-- Se añade después de las migraciones de los módulos; los checks de apagado
-- impiden ocultar saldos, sellos pendientes o mesas con trabajo en curso.
CREATE FUNCTION maxinego_internal.set_store_module(p_tenant uuid,p_module text,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE v_store public.stores%ROWTYPE; actor uuid:=auth.uid(); prev boolean;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Solo SuperAdmin puede habilitar módulos' USING ERRCODE='42501'; END IF;
 IF p_module IS NULL OR p_module NOT IN ('clientes','fideliza','referidos','billar') OR p_enabled IS NULL THEN RAISE EXCEPTION 'Módulo inválido' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_store FROM public.stores WHERE id=p_tenant FOR UPDATE;
 IF v_store.id IS NULL OR p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid THEN RAISE EXCEPTION 'El Laboratorio conserva sus módulos de prueba' USING ERRCODE='22023'; END IF;
 IF p_enabled AND (v_store.status::text NOT IN ('activo','prueba') OR v_store.plan_id::text NOT IN ('basic','pro')) THEN RAISE EXCEPTION 'El comercio debe estar activo o en prueba con plan Basic o Pro' USING ERRCODE='22023'; END IF;
 IF p_enabled AND p_module='billar' AND v_store.store_type::text NOT IN ('servicios','general') THEN RAISE EXCEPTION 'Billar disponible para servicios o comercio general' USING ERRCODE='22023'; END IF;
 -- Fila de comercio serializa cambios de configuración; se bloquean filas
 -- de permisos en orden fijo para que ningún RPC inicie trabajo durante la baja.
 INSERT INTO maxinego_internal.store_module_entitlements(tenant_id,module,enabled,updated_by)
 VALUES(p_tenant,p_module,false,actor) ON CONFLICT(tenant_id,module) DO NOTHING;
 PERFORM 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant ORDER BY module FOR UPDATE;
 SELECT enabled INTO prev FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant AND module=p_module;
 IF prev IS NOT DISTINCT FROM p_enabled THEN RETURN maxinego_internal.get_store_modules(p_tenant); END IF;
 IF p_module='clientes' AND NOT p_enabled AND EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant AND module='fideliza' AND enabled) THEN
   RAISE EXCEPTION 'Deshabilitá Fideliza antes de Clientes' USING ERRCODE='22023';
 END IF;
 IF p_module='fideliza' AND p_enabled THEN
   INSERT INTO maxinego_internal.store_module_entitlements(tenant_id,module,enabled,updated_by)
   VALUES(p_tenant,'clientes',true,actor)
   ON CONFLICT (tenant_id,module) DO UPDATE SET enabled=true,updated_by=actor,updated_at=clock_timestamp() WHERE NOT store_module_entitlements.enabled;
   IF FOUND THEN INSERT INTO maxinego_internal.store_module_changes(tenant_id,module,enabled,changed_by) VALUES(p_tenant,'clientes',true,actor); END IF;
 END IF;
 IF p_module='fideliza' AND NOT p_enabled AND (
  EXISTS(SELECT 1 FROM maxinego_internal.fideliza_programs p WHERE p.tenant_id=p_tenant AND p.enabled)
  OR EXISTS (SELECT 1 FROM maxinego_internal.fideliza_cards c WHERE c.tenant_id=p_tenant AND c.revoked_at IS NULL AND
   (SELECT coalesce(sum(m.delta),0)-count(a.movement_id) FROM maxinego_internal.fideliza_movements m LEFT JOIN maxinego_internal.fideliza_adjustments a ON a.movement_id=m.id WHERE m.tenant_id=c.tenant_id AND m.card_id=c.id) <> 0)
 ) THEN RAISE EXCEPTION 'Pausá las inscripciones y conciliá saldos de Fideliza primero' USING ERRCODE='22023'; END IF;
 IF p_module='billar' AND NOT p_enabled AND (
   EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot s WHERE s.tenant_id=p_tenant AND (s.closed_at IS NULL OR (s.settled_at IS NULL AND greatest(0,s.play_cents+s.items_cents-s.advance_cents)>0)))
   OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r WHERE r.tenant_id=p_tenant AND r.ends_at>clock_timestamp()
   AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,clock_timestamp()) IN ('pending','confirmed','arrived')
   AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id))
 ) THEN RAISE EXCEPTION 'Cerrá las cuentas y gestioná las reservas de Billar antes de deshabilitar' USING ERRCODE='22023'; END IF;
 UPDATE maxinego_internal.store_module_entitlements SET enabled=p_enabled,updated_at=clock_timestamp(),updated_by=actor WHERE tenant_id=p_tenant AND module=p_module;
 INSERT INTO maxinego_internal.store_module_changes(tenant_id,module,enabled,changed_by) VALUES(p_tenant,p_module,p_enabled,actor);
 RETURN maxinego_internal.get_store_modules(p_tenant);
END;
$fn$;
CREATE FUNCTION public.set_store_module(p_tenant uuid,p_module text,p_enabled boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.set_store_module(p_tenant,p_module,p_enabled); $$;
REVOKE ALL ON FUNCTION public.set_store_module(uuid,text,boolean),maxinego_internal.set_store_module(uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_store_module(uuid,text,boolean),maxinego_internal.set_store_module(uuid,text,boolean) TO authenticated;
-- END TOGGLE RELEASE
