-- Referidos 3A: enlace compartible de prueba, solo Laboratorio.
-- No registra interesados, pagos, suscripciones, créditos ni recompensas.
SET LOCAL lock_timeout = '3s';

CREATE TABLE maxinego_internal.referral_invitations (
  tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE
    CHECK (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
  code text NOT NULL UNIQUE CHECK (code ~ '^MXR-[0-9a-f]{32}$'),
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid NOT NULL
);
ALTER TABLE maxinego_internal.referral_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON maxinego_internal.referral_invitations FROM PUBLIC, anon, authenticated, service_role;

-- El código es un identificador público compartible, NO una credencial.
-- Solo un administrador vigente del Laboratorio puede emitir/leer su enlace.
-- La vista pública de prueba no consulta ninguna tabla ni RPC.
CREATE FUNCTION maxinego_internal.referral_invitation_pilot(p_tenant uuid,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
  actor uuid := auth.uid();
  invite maxinego_internal.referral_invitations%ROWTYPE;
BEGIN
  IF actor IS NULL OR p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
    OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE THEN
    RAISE EXCEPTION 'Referidos no autorizado' USING ERRCODE='42501';
  END IF;
  IF p_action IS DISTINCT FROM 'read' AND p_action IS DISTINCT FROM 'issue' THEN
    RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='22023';
  END IF;
  IF p_action='issue' THEN
    -- Reintentos o solicitudes simultáneas conservan el primer código emitido.
    INSERT INTO maxinego_internal.referral_invitations(tenant_id,code,issued_by)
    VALUES(p_tenant,'MXR-'||replace(gen_random_uuid()::text,'-',''),actor)
    ON CONFLICT (tenant_id) DO NOTHING;
  END IF;
  SELECT * INTO invite FROM maxinego_internal.referral_invitations WHERE tenant_id=p_tenant;
  RETURN jsonb_build_object('invitation',CASE WHEN invite.tenant_id IS NULL THEN NULL
    ELSE jsonb_build_object('code',invite.code,'issued_at',invite.issued_at) END);
END;
$fn$;

CREATE FUNCTION public.referral_invitation_pilot(p_tenant uuid,p_action text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog
AS $$ SELECT maxinego_internal.referral_invitation_pilot(p_tenant,p_action); $$;
REVOKE ALL ON FUNCTION public.referral_invitation_pilot(uuid,text), maxinego_internal.referral_invitation_pilot(uuid,text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.referral_invitation_pilot(uuid,text), maxinego_internal.referral_invitation_pilot(uuid,text)
TO authenticated;
