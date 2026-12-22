-- Clientes 1B, piloto exclusivo: tabla nueva, sin backfill ni cambios en pedidos/citas.
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.merchant_customer_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  manual boolean NOT NULL,
  name text,
  phone text,
  email text,
  tags text[] NOT NULL DEFAULT '{}',
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT merchant_customer_profiles_unique UNIQUE (tenant_id, key_hash),
  CONSTRAINT merchant_customer_profiles_pilot CHECK (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
  CONSTRAINT merchant_customer_profiles_contact CHECK (
    (manual AND name IS NOT NULL AND char_length(btrim(name)) BETWEEN 2 AND 100
      AND phone IS NOT NULL AND phone ~ '^[1-9][0-9]{6,14}$'
      AND (email IS NULL OR (char_length(email) <= 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')))
    OR (NOT manual AND name IS NULL AND phone IS NULL AND email IS NULL)
  ),
  CONSTRAINT merchant_customer_profiles_tags CHECK (
    array_ndims(tags) IS NOT DISTINCT FROM CASE WHEN cardinality(tags) = 0 THEN NULL ELSE 1 END
    AND cardinality(tags) <= 4
    AND array_position(tags, NULL) IS NULL
    AND tags <@ ARRAY['VIP','Frecuente','Nuevo','Preferente']::text[]
    AND cardinality(tags) = (('VIP' = ANY(tags))::int + ('Frecuente' = ANY(tags))::int + ('Nuevo' = ANY(tags))::int + ('Preferente' = ANY(tags))::int)
  )
);
ALTER TABLE public.merchant_customer_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.merchant_customer_profiles FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.merchant_customer_profiles TO authenticated;
GRANT INSERT (tenant_id,key_hash,manual,name,phone,email,tags) ON public.merchant_customer_profiles TO authenticated;
GRANT UPDATE (tags) ON public.merchant_customer_profiles TO authenticated;
-- El acceso no depende del plan, del slug, de metadatos del usuario ni del frontend.
CREATE POLICY customer_profiles_select ON public.merchant_customer_profiles FOR SELECT TO authenticated
USING (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id));
CREATE POLICY customer_profiles_insert ON public.merchant_customer_profiles FOR INSERT TO authenticated
WITH CHECK (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id));
CREATE POLICY customer_profiles_update ON public.merchant_customer_profiles FOR UPDATE TO authenticated
USING (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id))
WITH CHECK (tenant_id = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid AND maxinego_internal.is_tenant_admin(tenant_id));

-- Generada en el servidor: cada escritura invalida la revisión de otras pantallas.
CREATE FUNCTION maxinego_internal.advance_customer_profile_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $revision$
BEGIN
  NEW.revision := gen_random_uuid();
  RETURN NEW;
END
$revision$;
REVOKE ALL ON FUNCTION maxinego_internal.advance_customer_profile_revision() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER merchant_customer_profiles_revision
BEFORE UPDATE ON public.merchant_customer_profiles
FOR EACH ROW EXECUTE FUNCTION maxinego_internal.advance_customer_profile_revision();
