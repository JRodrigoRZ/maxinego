-- Registro manual de abonos. Solo añade objetos nuevos, sin importar el historial local.
SET LOCAL lock_timeout = '4s';

CREATE TABLE public.subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  plan_id text NOT NULL CHECK (plan_id IN ('free','basic','pro')),
  cycle text NOT NULL CHECK (cycle IN ('mensual','semestral','anual')),
  amount numeric NOT NULL CHECK (amount > 0 AND amount < 10000000000 AND amount = round(amount,2)),
  paid_on date NOT NULL CHECK (isfinite(paid_on)),
  reference text NOT NULL CHECK (length(reference) BETWEEN 3 AND 80 AND reference ~ '[A-Za-z0-9]' AND reference !~ '[[:cntrl:]]'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  reported_by uuid NOT NULL DEFAULT auth.uid(),
  reported_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  bank_confirmed boolean NOT NULL DEFAULT false,
  rejection_reason text,
  CONSTRAINT subscription_decision CHECK (
    (status='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND NOT bank_confirmed AND rejection_reason IS NULL)
    OR (reviewed_by IS NOT NULL AND reviewed_by <> reported_by AND reviewed_at IS NOT NULL AND (
      (status='verified' AND bank_confirmed AND rejection_reason IS NULL)
      OR (status='rejected' AND NOT bank_confirmed AND rejection_reason IS NOT NULL AND length(rejection_reason) BETWEEN 3 AND 300)
    ))
  )
);
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_payments FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.subscription_payments TO authenticated;
GRANT INSERT (tenant_id, cycle, amount, paid_on, reference) ON public.subscription_payments TO authenticated;
GRANT UPDATE (status, bank_confirmed, rejection_reason) ON public.subscription_payments TO authenticated;

CREATE INDEX subscription_tenant_history ON public.subscription_payments (tenant_id, reported_at DESC);
-- Un rechazo admite corrección. Otra tienda no puede bloquear la recepción del reporte.
CREATE UNIQUE INDEX subscription_open_reference ON public.subscription_payments
  (tenant_id, upper(regexp_replace(reference, '[[:space:]]+', '', 'g'))) WHERE status <> 'rejected';
CREATE UNIQUE INDEX subscription_verified_reference ON public.subscription_payments
  (upper(regexp_replace(reference, '[[:space:]]+', '', 'g'))) WHERE status = 'verified';

CREATE POLICY subscription_read ON public.subscription_payments FOR SELECT TO authenticated
  USING (maxinego_internal.is_tenant_admin(tenant_id));
CREATE POLICY subscription_report ON public.subscription_payments FOR INSERT TO authenticated
  WITH CHECK (maxinego_internal.is_tenant_admin(tenant_id)
    AND NOT (SELECT maxinego_internal.is_superadmin())
    AND reported_by = (SELECT auth.uid()) AND status = 'pending');
CREATE POLICY subscription_review ON public.subscription_payments FOR UPDATE TO authenticated
  USING ((SELECT maxinego_internal.is_superadmin()) AND status='pending' AND reported_by <> (SELECT auth.uid()))
  WITH CHECK ((SELECT maxinego_internal.is_superadmin()) AND reviewed_by = (SELECT auth.uid())
    AND status IN ('verified','rejected'));

CREATE FUNCTION maxinego_internal.record_subscription_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $payment$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT s.plan_id INTO NEW.plan_id FROM public.stores s WHERE s.id=NEW.tenant_id;
    NEW.reference := btrim(NEW.reference);
    IF NEW.paid_on > (now() AT TIME ZONE 'America/La_Paz')::date THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='PAYMENT_DATE_IN_FUTURE';
    END IF;
  ELSE
    NEW.reviewed_by := auth.uid();
    NEW.reviewed_at := clock_timestamp();
    NEW.rejection_reason := nullif(btrim(NEW.rejection_reason), '');
  END IF;
  RETURN NEW;
END
$payment$;
REVOKE ALL ON FUNCTION maxinego_internal.record_subscription_payment() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_subscription_payment BEFORE INSERT OR UPDATE ON public.subscription_payments
FOR EACH ROW EXECUTE FUNCTION maxinego_internal.record_subscription_payment();
