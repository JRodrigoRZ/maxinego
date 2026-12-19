-- Los dos caminos de escritura comparten la clave de create_appointment_atomic.
-- AFTER respeta las políticas y restricciones de la fila antes de consultar la agenda.
SET LOCAL lock_timeout = '4s';

CREATE FUNCTION maxinego_internal.guard_appointment_block_overlap()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog
AS $guard$
DECLARE
  starts_at timestamp := NEW.date + NEW.start_time::time;
  ends_at timestamp := starts_at + make_interval(mins => NEW.duration_minutes);
BEGIN
  -- Una consulta separada después de esperar toma una instantánea actualizada
  -- en READ COMMITTED. La operación concurrente perdedora revierte su escritura.
  PERFORM pg_advisory_xact_lock(hashtext(NEW.professional_id::text || ':' || NEW.date::text)::bigint);

  IF TG_TABLE_NAME = 'appointment_blocks' THEN
    IF EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.tenant_id = NEW.tenant_id AND a.professional_id = NEW.professional_id
        AND a.date = NEW.date AND a.status IN ('pending','confirmed')
        AND a.date + a.start_time::time < ends_at
        AND a.date + a.start_time::time + make_interval(mins => a.duration_minutes) > starts_at
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'OVERLAP_CONFLICT_APPOINTMENT';
    END IF;
  ELSIF EXISTS (
    SELECT 1 FROM public.appointment_blocks b
    WHERE b.tenant_id = NEW.tenant_id AND b.professional_id = NEW.professional_id
      AND b.date = NEW.date
      AND b.date + b.start_time::time < ends_at
      AND b.date + b.start_time::time + make_interval(mins => b.duration_minutes) > starts_at
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'OVERLAP_CONFLICT_BLOCK';
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION maxinego_internal.guard_appointment_block_overlap()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_guard_appointment_block
AFTER INSERT OR UPDATE OF tenant_id, professional_id, date, start_time, duration_minutes
ON public.appointment_blocks FOR EACH ROW
EXECUTE FUNCTION maxinego_internal.guard_appointment_block_overlap();

CREATE TRIGGER trg_guard_active_appointment
AFTER INSERT OR UPDATE OF tenant_id, professional_id, date, start_time, duration_minutes, status
ON public.appointments FOR EACH ROW
WHEN (NEW.status IN ('pending','confirmed'))
EXECUTE FUNCTION maxinego_internal.guard_appointment_block_overlap();
