-- Verificaciones nuevas: iniciar el ciclo en el día civil de confirmación en Bolivia.
-- Históricos: period_started_on permanece NULL y no cambia su vencimiento.
-- PostgreSQL 17+: cambiar la expresión almacenada reescribe la tabla; coordinar el despliegue.
SET LOCAL lock_timeout = '4s';
ALTER TABLE public.subscription_payments
  ADD COLUMN period_started_on date,
  ADD CONSTRAINT subscription_period_start_valid CHECK (
    period_started_on IS NULL OR (status = 'verified' AND isfinite(period_started_on))
  );
ALTER TABLE public.subscription_payments
  ALTER COLUMN renewal_on SET EXPRESSION AS (
    CASE WHEN status = 'verified' THEN
      (COALESCE(period_started_on, paid_on) + CASE cycle
        WHEN 'mensual' THEN interval '1 month'
        WHEN 'semestral' THEN interval '6 months'
        WHEN 'anual' THEN interval '12 months'
      END)::date
    END
  );

CREATE OR REPLACE FUNCTION maxinego_internal.record_subscription_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $payment$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT s.plan_id INTO NEW.plan_id FROM public.stores s WHERE s.id=NEW.tenant_id;
    NEW.reference := btrim(NEW.reference);
    NEW.period_started_on := NULL;
    IF NEW.paid_on > (now() AT TIME ZONE 'America/La_Paz')::date THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='PAYMENT_DATE_IN_FUTURE';
    END IF;
  ELSE
    NEW.reviewed_by := auth.uid();
    NEW.reviewed_at := clock_timestamp();
    NEW.rejection_reason := nullif(btrim(NEW.rejection_reason), '');
    IF OLD.status = 'pending' AND NEW.status = 'verified' THEN
      NEW.period_started_on := (NEW.reviewed_at AT TIME ZONE 'America/La_Paz')::date;
    ELSE
      NEW.period_started_on := OLD.period_started_on;
    END IF;
  END IF;
  RETURN NEW;
END
$payment$;
