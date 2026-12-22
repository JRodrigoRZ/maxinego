-- Fideliza 2A: solo Laboratorio, sin inscripciones automáticas, sellos ni canjes.
-- Tablas privadas, sin datos iniciales ni modificación de tablas preexistentes.
SET LOCAL lock_timeout = '3s';

CREATE TABLE maxinego_internal.fideliza_programs (
  tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE
    CHECK (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
  goal integer NOT NULL CHECK (goal BETWEEN 2 AND 10),
  reward text NOT NULL CHECK (char_length(btrim(reward)) BETWEEN 3 AND 100),
  theme text NOT NULL CHECK (theme IN ('indigo','ocean','coral')),
  enabled boolean NOT NULL,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL
);

CREATE TABLE maxinego_internal.fideliza_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES maxinego_internal.fideliza_programs(tenant_id) ON DELETE CASCADE
    CHECK (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
  profile_id uuid NOT NULL REFERENCES public.merchant_customer_profiles(id) ON DELETE CASCADE,
  token_hash text UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  goal integer NOT NULL CHECK (goal BETWEEN 2 AND 10),
  reward text NOT NULL CHECK (char_length(btrim(reward)) BETWEEN 3 AND 100),
  theme text NOT NULL CHECK (theme IN ('indigo','ocean','coral')),
  consent_version text NOT NULL DEFAULT 'fideliza-pilot-2a-v1' CHECK(consent_version='fideliza-pilot-2a-v1'),
  consent_at timestamptz NOT NULL DEFAULT now(),
  attested_by uuid NOT NULL,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  revoked_at timestamptz,
  UNIQUE (tenant_id, profile_id),
  CHECK ((revoked_at IS NULL) = (token_hash IS NOT NULL))
);
CREATE INDEX fideliza_cards_profile_idx ON maxinego_internal.fideliza_cards(profile_id);

CREATE TABLE maxinego_internal.fideliza_card_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES maxinego_internal.fideliza_cards(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('issued','rotated','revoked')),
  actor_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fideliza_card_events_card_idx ON maxinego_internal.fideliza_card_events(card_id);
ALTER TABLE maxinego_internal.fideliza_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.fideliza_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.fideliza_card_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.fideliza_programs, maxinego_internal.fideliza_cards,
  maxinego_internal.fideliza_card_events FROM PUBLIC, anon, authenticated, service_role;

-- Solo una puerta de entrada autenticada; no consulta por teléfono, UUID ni QR público.
-- La función privilegiada permanece en un esquema no expuesto y todos los caminos
-- validan el tenant exacto y la membresía administrativa vigente.
CREATE FUNCTION maxinego_internal.fideliza_pilot(p_tenant uuid, p_action text, p_input jsonb)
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
  IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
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
    INSERT INTO maxinego_internal.fideliza_cards(tenant_id,profile_id,token_hash,goal,reward,theme,attested_by)
    VALUES(p_tenant,(p_input->>'profile_id')::uuid,encode(sha256(convert_to(raw_token,'UTF8')),'hex'),program.goal,program.reward,program.theme,actor)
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

-- El único RPC visible es invoker, con permisos explícitos. No expone las tablas.
CREATE FUNCTION public.fideliza_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.fideliza_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.fideliza_pilot(uuid,text,jsonb), maxinego_internal.fideliza_pilot(uuid,text,jsonb)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fideliza_pilot(uuid,text,jsonb), maxinego_internal.fideliza_pilot(uuid,text,jsonb)
TO authenticated;
