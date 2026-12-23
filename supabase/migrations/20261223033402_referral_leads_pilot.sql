-- Referidos 3B: seguimiento exclusivamente de altas ficticias en Laboratorio.
-- No toca stores, orders, appointments, subscription_payments ni vencimientos.
SET LOCAL lock_timeout = '3s';

CREATE TABLE maxinego_internal.referral_leads_pilot (
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.referral_invitations(tenant_id) ON DELETE CASCADE
   CHECK(tenant_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 fixture_key text NOT NULL CHECK(fixture_key ~ '^LAB-REF-(0[1-9]|1[0-2])$'),
 invitation_code text NOT NULL CHECK(invitation_code ~ '^MXR-[0-9a-f]{32}$'),
 plan text NOT NULL CHECK(plan IN ('basic','pro')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','validated','rejected')),
 paid_simulated boolean NOT NULL DEFAULT false,
 activated_simulated boolean NOT NULL DEFAULT false,
 rejection_reason text CHECK(rejection_reason IN ('no_pago','no_alta','duplicado','otro')),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 requested_at timestamptz NOT NULL DEFAULT now(),
 requested_by uuid NOT NULL,
 reviewed_at timestamptz,
 reviewed_by uuid,
 PRIMARY KEY(tenant_id,fixture_key),
 CHECK (
   (status='pending' AND NOT paid_simulated AND NOT activated_simulated AND rejection_reason IS NULL AND reviewed_at IS NULL AND reviewed_by IS NULL)
   OR (status='validated' AND paid_simulated AND activated_simulated AND rejection_reason IS NULL AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)
   OR (status='rejected' AND NOT paid_simulated AND NOT activated_simulated AND rejection_reason IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)
 )
);
ALTER TABLE maxinego_internal.referral_leads_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.referral_leads_pilot FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION maxinego_internal.referral_lead_pilot(p_tenant uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 actor uuid := auth.uid();
 reviewer boolean;
 invite maxinego_internal.referral_invitations%ROWTYPE;
 lead maxinego_internal.referral_leads_pilot%ROWTYPE;
 fixture text;
 chosen_plan text;
 reason text;
BEGIN
 IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
  OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
   RAISE EXCEPTION 'Referidos no autorizado' USING ERRCODE='42501';
 END IF;
 reviewer := maxinego_internal.is_superadmin() IS TRUE;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_action IS NULL OR p_action NOT IN ('read','register','validate','reject') THEN
   RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';
 END IF;
 IF p_action<>'read' THEN
   -- Serializa todas las mutaciones por la invitación del único piloto.
   SELECT * INTO invite FROM maxinego_internal.referral_invitations WHERE tenant_id=p_tenant FOR UPDATE;
   IF invite.tenant_id IS NULL THEN RAISE EXCEPTION 'Emití la invitación primero'; END IF;
   fixture := p_input->>'fixture_key';
   IF fixture IS NULL OR fixture !~ '^LAB-REF-(0[1-9]|1[0-2])$' THEN
     RAISE EXCEPTION 'Solo comercios ficticios del piloto' USING ERRCODE='22023';
   END IF;
   IF p_action='register' THEN
     chosen_plan:=p_input->>'plan';
     IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR p_input->>'code' IS DISTINCT FROM invite.code
       OR chosen_plan IS NULL OR chosen_plan NOT IN ('basic','pro') THEN
       RAISE EXCEPTION 'Invitación o solicitud ficticia no válida' USING ERRCODE='22023';
     END IF;
     INSERT INTO maxinego_internal.referral_leads_pilot(tenant_id,fixture_key,invitation_code,plan,requested_by)
     VALUES(p_tenant,fixture,invite.code,chosen_plan,actor) ON CONFLICT (tenant_id,fixture_key) DO NOTHING;
     SELECT * INTO lead FROM maxinego_internal.referral_leads_pilot WHERE tenant_id=p_tenant AND fixture_key=fixture;
     -- El mismo intento es idempotente. No se reatribuye ni edita una solicitud existente.
     IF lead.plan IS DISTINCT FROM chosen_plan OR lead.invitation_code IS DISTINCT FROM invite.code THEN
       RAISE EXCEPTION 'El comercio ficticio ya tiene una solicitud';
     END IF;
   ELSE
     IF NOT reviewer THEN RAISE EXCEPTION 'Solo SuperAdmin puede revisar' USING ERRCODE='42501'; END IF;
     SELECT * INTO lead FROM maxinego_internal.referral_leads_pilot WHERE tenant_id=p_tenant AND fixture_key=fixture FOR UPDATE;
     IF lead.fixture_key IS NULL OR lead.status<>'pending' OR lead.revision::text IS DISTINCT FROM p_input->>'revision' OR p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN
       RAISE EXCEPTION 'Solicitud no pendiente o modificada; actualizá';
     END IF;
     IF p_action='validate' THEN
       IF p_input->'paid_simulated' IS DISTINCT FROM 'true'::jsonb OR p_input->'activated_simulated' IS DISTINCT FROM 'true'::jsonb THEN
         RAISE EXCEPTION 'Confirmá el pago y la activación simulados' USING ERRCODE='22023';
       END IF;
       UPDATE maxinego_internal.referral_leads_pilot SET status='validated',paid_simulated=true,activated_simulated=true,
         reviewed_by=actor,reviewed_at=now(),revision=gen_random_uuid() WHERE tenant_id=p_tenant AND fixture_key=fixture;
     ELSE
       reason:=p_input->>'reason';
       IF reason IS NULL OR reason NOT IN ('no_pago','no_alta','duplicado','otro') THEN RAISE EXCEPTION 'Motivo no válido' USING ERRCODE='22023'; END IF;
       UPDATE maxinego_internal.referral_leads_pilot SET status='rejected',rejection_reason=reason,
         reviewed_by=actor,reviewed_at=now(),revision=gen_random_uuid() WHERE tenant_id=p_tenant AND fixture_key=fixture;
     END IF;
   END IF;
 END IF;
 RETURN jsonb_build_object('invitation_issued',EXISTS(SELECT 1 FROM maxinego_internal.referral_invitations i WHERE i.tenant_id=p_tenant),
   'can_review',reviewer,'leads',coalesce((SELECT jsonb_agg(jsonb_build_object('fixture_key',l.fixture_key,'plan',l.plan,'status',l.status,
    'revision',l.revision,'requested_at',l.requested_at,'reviewed_at',l.reviewed_at,'rejection_reason',l.rejection_reason)
    ORDER BY l.requested_at,l.fixture_key) FROM maxinego_internal.referral_leads_pilot l WHERE l.tenant_id=p_tenant),'[]'::jsonb));
END;
$fn$;

CREATE FUNCTION public.referral_lead_pilot(p_tenant uuid,p_action text,p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.referral_lead_pilot(p_tenant,p_action,p_input); $$;
REVOKE ALL ON FUNCTION public.referral_lead_pilot(uuid,text,jsonb),maxinego_internal.referral_lead_pilot(uuid,text,jsonb)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.referral_lead_pilot(uuid,text,jsonb),maxinego_internal.referral_lead_pilot(uuid,text,jsonb)
TO authenticated;
