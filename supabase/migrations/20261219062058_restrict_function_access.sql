-- Maxinego: conservar los OID de los auxiliares usados en políticas de RLS y Storage.
SET LOCAL lock_timeout = '4s';
CREATE SCHEMA maxinego_internal AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA maxinego_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA maxinego_internal TO anon, authenticated, service_role;

ALTER FUNCTION public.update_updated_at_column() SET search_path = pg_catalog;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- Ambas operaciones se invocan desde el servidor, que valida el horario y la tienda.
REVOKE EXECUTE ON FUNCTION public.create_appointment_atomic(uuid,uuid,uuid,character varying,uuid,character varying,character varying,character varying,character varying,date,character varying,integer,text),
  public.get_public_occupied_intervals(uuid,uuid,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_appointment_atomic(uuid,uuid,uuid,character varying,uuid,character varying,character varying,character varying,character varying,date,character varying,integer,text),
  public.get_public_occupied_intervals(uuid,uuid,date) TO service_role;

ALTER FUNCTION public.get_user_tenant_ids() SET SCHEMA maxinego_internal;
ALTER FUNCTION public.is_superadmin() SET SCHEMA maxinego_internal;
ALTER FUNCTION public.is_tenant_admin(uuid) SET SCHEMA maxinego_internal;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA maxinego_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA maxinego_internal TO authenticated, service_role;
-- La política receipts_upload necesita evaluar esta función también sin sesión.
GRANT EXECUTE ON FUNCTION maxinego_internal.get_user_tenant_ids() TO anon;

-- Las referencias textuales de PL/pgSQL requieren el nuevo nombre cualificado.
DO $helpers$
DECLARE
  fn regprocedure;
  definition text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['maxinego_internal.is_tenant_admin(uuid)'::regprocedure,
                            'maxinego_internal.get_user_tenant_ids()'::regprocedure] LOOP
    definition := pg_get_functiondef(fn);
    IF position('FROM store_users su' IN definition) = 0 THEN
      RAISE EXCEPTION 'Definición inesperada en %', fn;
    END IF;
    definition := replace(definition, 'FROM store_users su', 'FROM public.store_users su');
    definition := replace(definition, 'is_superadmin()', 'maxinego_internal.is_superadmin()');
    EXECUTE definition;
  END LOOP;
  definition := pg_get_functiondef('public.store_analytics(uuid)'::regprocedure);
  IF position('public.is_superadmin()' IN definition) = 0 OR
     position('public.get_user_tenant_ids()' IN definition) = 0 THEN
    RAISE EXCEPTION 'Definición inesperada de estadísticas';
  END IF;
  definition := replace(definition, 'public.is_superadmin()', 'maxinego_internal.is_superadmin()');
  EXECUTE replace(definition, 'public.get_user_tenant_ids()', 'maxinego_internal.get_user_tenant_ids()');
END
$helpers$;
ALTER FUNCTION maxinego_internal.get_user_tenant_ids() SET search_path = pg_catalog;
ALTER FUNCTION maxinego_internal.is_tenant_admin(uuid) SET search_path = pg_catalog;
