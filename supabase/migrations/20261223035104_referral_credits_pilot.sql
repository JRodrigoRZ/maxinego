-- Referidos 3C: libro de créditos simulados; no modifica suscripciones reales.
SET LOCAL lock_timeout='3s';
CREATE TABLE maxinego_internal.referral_credits_pilot (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.referral_invitations(tenant_id) ON DELETE CASCADE
   CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 months smallint NOT NULL DEFAULT 1 CHECK(months=1),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL,
 applied_at timestamptz,
 applied_by uuid,
 PRIMARY KEY(tenant_id,id),
 CHECK((applied_at IS NULL)=(applied_by IS NULL))
);
CREATE TABLE maxinego_internal.referral_credit_sources_pilot (
 tenant_id uuid NOT NULL CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 credit_id uuid NOT NULL,
 fixture_key text NOT NULL,
 position smallint NOT NULL CHECK(position BETWEEN 1 AND 3),
 PRIMARY KEY(tenant_id,fixture_key),
 UNIQUE(tenant_id,credit_id,position),
 FOREIGN KEY(tenant_id,credit_id) REFERENCES maxinego_internal.referral_credits_pilot(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,fixture_key) REFERENCES maxinego_internal.referral_leads_pilot(tenant_id,fixture_key) ON DELETE CASCADE
);
ALTER TABLE maxinego_internal.referral_credits_pilot ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.referral_credit_sources_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.referral_credits_pilot,maxinego_internal.referral_credit_sources_pilot FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.referral_credit_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 actor uuid:=auth.uid();
 reviewer boolean;
 invite maxinego_internal.referral_invitations%ROWTYPE;
 credit maxinego_internal.referral_credits_pilot%ROWTYPE;
 candidate text[];
 already_issued boolean;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
  OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
   RAISE EXCEPTION 'Referidos no autorizado' USING ERRCODE='42501';
 END IF;
 reviewer:=maxinego_internal.is_superadmin() IS TRUE;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_action IS NULL OR p_action NOT IN ('read','issue','apply') THEN
   RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';
 END IF;
 IF p_action<>'read' THEN
   IF NOT reviewer THEN RAISE EXCEPTION 'Solo SuperAdmin puede gestionar créditos' USING ERRCODE='42501'; END IF;
   IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirmá la simulación' USING ERRCODE='22023'; END IF;
   -- Mismo orden de bloqueo que 3B. No se eligen fuentes desde el cliente.
   SELECT * INTO invite FROM maxinego_internal.referral_invitations WHERE tenant_id=p_tenant FOR UPDATE;
   IF invite.tenant_id IS NULL THEN RAISE EXCEPTION 'Emití una invitación primero'; END IF;
   IF p_action='issue' THEN
     -- Únicamente el grupo exacto de tres presentado para aprobación, en orden estable.
     IF jsonb_typeof(p_input->'sources') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Grupo inválido' USING ERRCODE='22023'; END IF;
     IF jsonb_array_length(p_input->'sources')<>3 THEN RAISE EXCEPTION 'Se requieren tres altas válidas' USING ERRCODE='22023'; END IF;
     SELECT EXISTS(SELECT 1 FROM maxinego_internal.referral_credits_pilot c WHERE c.tenant_id=p_tenant
       AND (SELECT jsonb_agg(s.fixture_key ORDER BY s.position) FROM maxinego_internal.referral_credit_sources_pilot s
        WHERE s.tenant_id=c.tenant_id AND s.credit_id=c.id)=p_input->'sources') INTO already_issued;
     IF NOT already_issued THEN
       SELECT array_agg(x.fixture_key ORDER BY x.reviewed_at,x.fixture_key) INTO candidate
       FROM (SELECT l.fixture_key,l.reviewed_at FROM maxinego_internal.referral_leads_pilot l
        WHERE l.tenant_id=p_tenant AND l.status='validated' AND l.paid_simulated AND l.activated_simulated
          AND NOT EXISTS(SELECT 1 FROM maxinego_internal.referral_credit_sources_pilot s WHERE s.tenant_id=l.tenant_id AND s.fixture_key=l.fixture_key)
        ORDER BY l.reviewed_at,l.fixture_key LIMIT 3) x;
       IF coalesce(cardinality(candidate),0)<>3 OR to_jsonb(candidate) IS DISTINCT FROM p_input->'sources' THEN
         RAISE EXCEPTION 'Grupo no disponible o modificado; actualizá';
       END IF;
       INSERT INTO maxinego_internal.referral_credits_pilot(tenant_id,created_by) VALUES(p_tenant,actor) RETURNING * INTO credit;
       INSERT INTO maxinego_internal.referral_credit_sources_pilot(tenant_id,credit_id,fixture_key,position)
         SELECT p_tenant,credit.id,x.key,x.pos::smallint FROM unnest(candidate) WITH ORDINALITY x(key,pos);
     END IF;
   ELSE
     SELECT * INTO credit FROM maxinego_internal.referral_credits_pilot WHERE tenant_id=p_tenant AND id=(p_input->>'credit_id')::uuid FOR UPDATE;
     IF credit.id IS NULL THEN RAISE EXCEPTION 'Crédito inexistente'; END IF;
     IF credit.applied_at IS NULL THEN
       IF (SELECT count(*) FROM maxinego_internal.referral_credit_sources_pilot s JOIN maxinego_internal.referral_leads_pilot l
           ON l.tenant_id=s.tenant_id AND l.fixture_key=s.fixture_key
           WHERE s.tenant_id=p_tenant AND s.credit_id=credit.id AND l.status='validated' AND l.paid_simulated AND l.activated_simulated)<>3 THEN
         RAISE EXCEPTION 'Las tres altas deben seguir válidas';
       END IF;
       UPDATE maxinego_internal.referral_credits_pilot SET applied_at=now(),applied_by=actor WHERE tenant_id=p_tenant AND id=credit.id;
     END IF; -- Reintento idempotente; conserva la primera fecha y el primer actor.
   END IF;
 END IF;
 -- Un solo snapshot para mostrar fuentes, grupos y créditos sin incoherencias.
 RETURN (WITH valid AS (
   SELECT l.fixture_key,l.reviewed_at,s.credit_id
   FROM maxinego_internal.referral_leads_pilot l LEFT JOIN maxinego_internal.referral_credit_sources_pilot s
     ON s.tenant_id=l.tenant_id AND s.fixture_key=l.fixture_key
   WHERE l.tenant_id=p_tenant AND l.status='validated' AND l.paid_simulated AND l.activated_simulated
 ), next_sources AS (SELECT fixture_key,reviewed_at FROM valid WHERE credit_id IS NULL ORDER BY reviewed_at,fixture_key LIMIT 3)
 SELECT jsonb_build_object('can_review',reviewer,'valid_count',(SELECT count(*) FROM valid),'unused_count',(SELECT count(*) FROM valid WHERE credit_id IS NULL),
   'next_group',coalesce((SELECT jsonb_agg(fixture_key ORDER BY reviewed_at,fixture_key) FROM next_sources),'[]'::jsonb),
   'credits',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'months',c.months,'created_at',c.created_at,'applied_at',c.applied_at,
     'sources',(SELECT jsonb_agg(s.fixture_key ORDER BY s.position) FROM maxinego_internal.referral_credit_sources_pilot s WHERE s.tenant_id=c.tenant_id AND s.credit_id=c.id))
     ORDER BY c.created_at,c.id) FROM maxinego_internal.referral_credits_pilot c WHERE c.tenant_id=p_tenant),'[]'::jsonb)));
END;
$fn$;

CREATE FUNCTION public.referral_credit_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.referral_credit_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.referral_credit_pilot(uuid,text,jsonb),maxinego_internal.referral_credit_pilot(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.referral_credit_pilot(uuid,text,jsonb),maxinego_internal.referral_credit_pilot(uuid,text,jsonb) TO authenticated;
