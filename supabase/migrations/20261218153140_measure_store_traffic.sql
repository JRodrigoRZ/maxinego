-- Ampliación independiente sin modificar los registros comerciales.
SET LOCAL lock_timeout = '3s';
-- Una sesión por navegador y comercio. Sin IP, nombre, teléfono, correo o identificador de usuario.
CREATE TABLE public.store_traffic (
  tenant_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  product_ids uuid[] NOT NULL DEFAULT '{}',
  conversion_key text,
  PRIMARY KEY (tenant_id, session_id)
);
CREATE INDEX store_traffic_recent ON public.store_traffic(tenant_id, started_at DESC);
CREATE UNIQUE INDEX store_traffic_receipt ON public.store_traffic(tenant_id, conversion_key)
  WHERE conversion_key IS NOT NULL;
ALTER TABLE public.store_traffic ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.store_traffic FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.store_traffic TO service_role;
GRANT SELECT (tenant_id, started_at, product_ids, conversion_key) ON public.store_traffic TO authenticated;
CREATE POLICY store_traffic_members ON public.store_traffic FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.get_user_tenant_ids()) OR (SELECT public.is_superadmin()));

-- Los reintentos y las aperturas repetidas no incrementan los totales.
CREATE FUNCTION public.record_store_traffic(
  p_tenant_id uuid, p_session_id uuid, p_product_id uuid, p_receipt_id uuid
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $record$
BEGIN
  IF p_session_id IS NULL OR NOT EXISTS (
    SELECT FROM public.stores WHERE id = p_tenant_id AND status IN ('activo','prueba')
  ) THEN RETURN; END IF;

  IF p_receipt_id IS NOT NULL THEN
    -- Solo atribuir un pedido o una cita reciente a una sesión ya registrada.
    IF NOT (EXISTS (SELECT FROM public.orders WHERE tenant_id=p_tenant_id AND id=p_receipt_id
                      AND created_at BETWEEN now() - interval '5 minutes' AND now())
         OR EXISTS (SELECT FROM public.appointments WHERE tenant_id=p_tenant_id AND id=p_receipt_id
                      AND created_at BETWEEN now() - interval '5 minutes' AND now()))
    THEN RETURN; END IF;
    BEGIN
      UPDATE public.store_traffic SET conversion_key = pg_catalog.md5(p_receipt_id::text)
       WHERE tenant_id=p_tenant_id AND session_id=p_session_id
         AND started_at > now() - interval '30 minutes' AND conversion_key IS NULL;
    EXCEPTION WHEN unique_violation THEN RETURN;
    END;
    RETURN;
  END IF;

  IF p_product_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.products WHERE id=p_product_id AND tenant_id=p_tenant_id AND status='activo'
  ) THEN RETURN; END IF;
  INSERT INTO public.store_traffic AS current_visit (tenant_id, session_id, product_ids)
  VALUES (p_tenant_id, p_session_id, CASE WHEN p_product_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[p_product_id] END)
  ON CONFLICT (tenant_id, session_id) DO UPDATE
    SET product_ids = array_append(current_visit.product_ids, p_product_id)
    WHERE p_product_id IS NOT NULL AND NOT (p_product_id = ANY(current_visit.product_ids))
      AND current_visit.started_at > now() - interval '30 minutes';
END
$record$;
REVOKE ALL ON FUNCTION public.record_store_traffic(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_store_traffic(uuid,uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.store_analytics(p_tenant_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $stats$
DECLARE
  today date := (now() AT TIME ZONE 'America/La_Paz')::date;
  start_day timestamptz := today::timestamp AT TIME ZONE 'America/La_Paz';
  start_week timestamptz := (today-6)::timestamp AT TIME ZONE 'America/La_Paz';
  start_month timestamptz := (today-29)::timestamp AT TIME ZONE 'America/La_Paz';
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.is_superadmin() THEN RAISE insufficient_privilege; END IF;
    RETURN (SELECT coalesce(jsonb_object_agg(tenant_id, visits),'{}'::jsonb)
      FROM (SELECT tenant_id, count(*) AS visits FROM public.store_traffic GROUP BY tenant_id) totals);
  END IF;
  IF NOT (public.is_superadmin() OR EXISTS (
    SELECT FROM public.get_user_tenant_ids() a WHERE a.tenant_id=p_tenant_id
  )) THEN RAISE insufficient_privilege; END IF;
  RETURN (
    WITH sessions AS (
      SELECT started_at, product_ids, conversion_key FROM public.store_traffic
      WHERE tenant_id=p_tenant_id AND started_at >= start_month AND started_at <= now()
    ), ranked AS (
      SELECT p.id, p.name, count(*) AS views
      FROM sessions s CROSS JOIN LATERAL unnest(s.product_ids) AS viewed(product_id)
      JOIN public.products p ON p.id=viewed.product_id AND p.tenant_id=p_tenant_id
      GROUP BY p.id,p.name ORDER BY views DESC,p.name,p.id LIMIT 5
    )
    SELECT jsonb_build_object(
      'todayVisits',count(*) FILTER (WHERE started_at >= start_day),
      'last7DaysVisits',count(*) FILTER (WHERE started_at >= start_week),
      'last30DaysVisits',count(*),
      'convertedVisits',count(conversion_key),
      'mostViewedProducts',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY views DESC,name,id) FROM ranked r),'[]'::jsonb),
      'totalOrders',(SELECT count(*) FROM public.orders WHERE tenant_id=p_tenant_id),
      'completedOrders',(SELECT count(*) FROM public.orders WHERE tenant_id=p_tenant_id AND status='completado'),
      'completedAmount',(SELECT coalesce(sum(total),0) FROM public.orders WHERE tenant_id=p_tenant_id AND status='completado'),
      'appointments',(SELECT count(*) FROM public.appointments WHERE tenant_id=p_tenant_id)
    ) FROM sessions
  );
END
$stats$;
REVOKE ALL ON FUNCTION public.store_analytics(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.store_analytics(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
