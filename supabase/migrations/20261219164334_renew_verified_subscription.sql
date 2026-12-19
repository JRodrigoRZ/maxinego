-- La renovación depende solo de la fecha del pago verificado y de su ciclo.
SET LOCAL lock_timeout = '4s';
ALTER TABLE public.subscription_payments
  ADD COLUMN renewal_on date GENERATED ALWAYS AS (
    CASE WHEN status = 'verified' THEN
      (paid_on + CASE cycle
        WHEN 'mensual' THEN interval '1 month'
        WHEN 'semestral' THEN interval '6 months'
        WHEN 'anual' THEN interval '12 months'
      END)::date
    END
  ) STORED;
