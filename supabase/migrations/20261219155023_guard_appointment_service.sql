-- Valida altas y reactivaciones en la misma transacción de la cita.
SET LOCAL lock_timeout = '4s';

CREATE FUNCTION maxinego_internal.guard_appointment_service()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog
AS $guard$
BEGIN
  -- Una pausa posterior permite gestionar las citas ya recibidas.
  IF TG_OP = 'UPDATE' AND OLD.status IN ('pending', 'confirmed')
     AND OLD.service_id = NEW.service_id AND OLD.tenant_id = NEW.tenant_id THEN
    RETURN NEW;
  END IF;

  -- FOR SHARE permite otras reservas y serializa los cambios de disponibilidad.
  -- Hay servicios antiguos sin el atributo is_service.
  PERFORM 1 FROM public.products p
  WHERE p.id = NEW.service_id AND p.tenant_id = NEW.tenant_id
    AND p.status = 'activo' AND p.is_available IS TRUE
    AND (p.attributes -> 'is_service') IS DISTINCT FROM 'false'::jsonb
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'APPOINTMENT_SERVICE_UNAVAILABLE';
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION maxinego_internal.guard_appointment_service()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_guard_appointment_service
AFTER INSERT OR UPDATE OF tenant_id, service_id, status
ON public.appointments FOR EACH ROW
WHEN (NEW.status IN ('pending', 'confirmed'))
EXECUTE FUNCTION maxinego_internal.guard_appointment_service();
