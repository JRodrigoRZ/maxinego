-- Protege el estado comercial en la base, además de la autorización de la API.
-- No altera comercios existentes, planes, RLS ni el flujo de verificación de pagos.
SET LOCAL lock_timeout = '3s';

CREATE FUNCTION maxinego_internal.guard_store_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $guard$
BEGIN
  IF CURRENT_USER <> 'service_role' THEN
    RAISE EXCEPTION 'El cambio de estado del comercio requiere una operación administrativa autorizada.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END
$guard$;

REVOKE ALL ON FUNCTION maxinego_internal.guard_store_status()
  FROM PUBLIC, anon, authenticated, service_role;

-- AFTER UPDATE observa el estado definitivo de la fila, incluso si otro
-- trigger BEFORE UPDATE hubiese cambiado ese campo. La excepción revierte
-- toda la sentencia. No interviene cuando el estado permanece igual.
CREATE TRIGGER stores_guard_status
AFTER UPDATE ON public.stores
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION maxinego_internal.guard_store_status();
