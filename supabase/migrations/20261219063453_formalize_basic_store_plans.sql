-- Formalizar el plan efectivo de tiendas anteriores al alta con plan obligatorio.
-- Ejecutar como migración transaccional. No asignar un plan implícito a nuevas altas.
SET LOCAL lock_timeout = '3s';
DO $plans$
DECLARE
  expected jsonb;
  actual jsonb;
BEGIN
  LOCK TABLE public.stores IN ACCESS EXCLUSIVE MODE;
  IF NOT EXISTS (
    SELECT FROM pg_trigger WHERE tgrelid = 'public.stores'::regclass
      AND tgname = 'trg_stores_updated_at' AND tgenabled = 'O'
      AND tgfoid = 'public.update_updated_at_column()'::regprocedure
  ) THEN
    RAISE EXCEPTION 'Revisar el disparador de fechas de tiendas antes de migrar';
  END IF;

  -- Comparar todas las columnas dentro de la transacción, sin exportar datos.
  SELECT jsonb_object_agg(s.id, to_jsonb(s) || jsonb_build_object('plan_id', coalesce(s.plan_id, 'basic')))
    INTO expected FROM public.stores AS s;

  -- Conservar updated_at. El bloqueo impide otras escrituras y los dos
  -- disparadores que protegen el plan siguen activos durante la actualización.
  ALTER TABLE public.stores DISABLE TRIGGER trg_stores_updated_at;
  SET LOCAL ROLE service_role;
  UPDATE public.stores SET plan_id = 'basic' WHERE plan_id IS NULL;
  RESET ROLE;
  ALTER TABLE public.stores ENABLE TRIGGER trg_stores_updated_at;
  ALTER TABLE public.stores ALTER COLUMN plan_id SET NOT NULL;

  SELECT jsonb_object_agg(s.id, to_jsonb(s)) INTO actual FROM public.stores AS s;
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Cambio inesperado en los registros de tiendas';
  END IF;
END
$plans$;
