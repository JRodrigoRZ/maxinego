-- Solo las nuevas operaciones con sesión verificada reciben un titular.
-- Los registros de invitado permanecen sin asignar.
ALTER TABLE public.appointments ADD COLUMN customer_id uuid;
CREATE INDEX appointments_customer_history ON public.appointments (customer_id, created_at DESC, id DESC)
  WHERE customer_id IS NOT NULL;

CREATE POLICY appointments_customer_select ON public.appointments
  FOR SELECT TO authenticated USING (customer_id = (SELECT auth.uid()));
CREATE POLICY appointments_no_client_assignment ON public.appointments
  AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (customer_id IS NULL);

-- El panel del comercio puede gestionar el estado, pero nunca reasignar un comprobante.
CREATE FUNCTION maxinego_internal.keep_buyer() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $guard$
BEGIN
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    RAISE EXCEPTION 'No se puede reasignar el titular' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END
$guard$;
REVOKE ALL ON FUNCTION maxinego_internal.keep_buyer() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER orders_keep_buyer BEFORE UPDATE OF customer_id ON public.orders
  FOR EACH ROW EXECUTE FUNCTION maxinego_internal.keep_buyer();
CREATE TRIGGER appointments_keep_buyer BEFORE UPDATE OF customer_id ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION maxinego_internal.keep_buyer();

-- Ambas variantes del alta usan la misma transacción y las mismas validaciones.
CREATE OR REPLACE FUNCTION public.create_buyer_order(p_customer_id uuid, p_id uuid, p_tenant_id uuid, p_customer_name text, p_customer_phone text, p_customer_email text, p_total numeric, p_checkout jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  saved public.orders%ROWTYPE;
  line_count integer;
  subtotal numeric;
  previous_items jsonb;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 1000
     OR jsonb_typeof(p_checkout) IS DISTINCT FROM 'object'
     OR p_checkout->>'version' IS DISTINCT FROM '1'
     OR nullif(p_checkout->>'orderNumber','') IS NULL
     OR (p_checkout->>'itemCount')::int IS DISTINCT FROM jsonb_array_length(p_items)
     OR nullif(p_checkout->>'paymentMethod','') IS NULL
     OR nullif(p_checkout->>'deliveryMethod','') IS NULL THEN
    RAISE EXCEPTION 'Pedido incompleto' USING ERRCODE = '22023';
  END IF;

  SELECT sum((x->>'quantity')::int * (x->>'unitPrice')::numeric) INTO subtotal
    FROM jsonb_array_elements(p_items) AS a(x);
  IF subtotal IS NULL OR subtotal IS DISTINCT FROM (p_checkout->>'subtotal')::numeric
     OR p_total IS DISTINCT FROM subtotal - (p_checkout->>'discount')::numeric
                                          + (p_checkout->>'shippingCost')::numeric THEN
    RAISE EXCEPTION 'Importes incoherentes' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.orders (id, tenant_id, customer_id, customer_name, customer_phone, customer_email,
                             status, total, checkout_details)
  VALUES (p_id, p_tenant_id, p_customer_id, p_customer_name, p_customer_phone, p_customer_email,
          'pendiente', p_total, p_checkout)
  ON CONFLICT (id) DO NOTHING
  RETURNING * INTO saved;

  IF FOUND THEN
    INSERT INTO public.order_items (tenant_id, order_id, product_id, quantity, unit_price, item_details)
    SELECT p_tenant_id, p_id, p.id, (x->>'quantity')::integer, (x->>'unitPrice')::numeric,
           (x - 'quantity' - 'unitPrice' - 'productId') || jsonb_build_object('position', pos)
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS lines(x, pos)
    JOIN public.products p ON p.id = (x->>'productId')::uuid AND p.tenant_id = p_tenant_id
    WHERE p.is_available AND p.status = 'activo' AND nullif(x->>'productName','') IS NOT NULL;
    GET DIAGNOSTICS line_count = ROW_COUNT;
    IF line_count <> jsonb_array_length(p_items) THEN
      RAISE EXCEPTION 'Producto no disponible en la tienda' USING ERRCODE = '22023';
    END IF;
  ELSE
    -- Un reintento tras perder la respuesta nunca sobrescribe el pedido original.
    SELECT * INTO saved FROM public.orders WHERE id = p_id AND tenant_id = p_tenant_id;
    IF NOT FOUND OR saved.customer_id IS DISTINCT FROM p_customer_id
       OR saved.checkout_details IS DISTINCT FROM p_checkout
       OR saved.customer_name IS DISTINCT FROM p_customer_name
       OR saved.customer_phone IS DISTINCT FROM p_customer_phone
       OR saved.customer_email IS DISTINCT FROM p_customer_email
       OR saved.total IS DISTINCT FROM p_total THEN
      RAISE EXCEPTION 'Identificador de pedido ocupado' USING ERRCODE = '23505';
    END IF;
    SELECT jsonb_agg((i.item_details - 'position') || jsonb_build_object(
        'productId', i.product_id, 'quantity', i.quantity, 'unitPrice', i.unit_price)
        ORDER BY (i.item_details->>'position')::integer)
      INTO previous_items FROM public.order_items i WHERE i.order_id=p_id AND i.tenant_id=p_tenant_id;
    IF previous_items IS DISTINCT FROM p_items THEN
      RAISE EXCEPTION 'Las líneas del pedido no coinciden' USING ERRCODE = '23505';
    END IF;
    line_count := jsonb_array_length(previous_items);
  END IF;

  RETURN jsonb_build_object('id', saved.id, 'tenant_id', saved.tenant_id,
    'customer_id', saved.customer_id, 'status', saved.status, 'total', saved.total, 'created_at', saved.created_at,
    'order_number', saved.checkout_details->>'orderNumber', 'item_count', line_count);
END
$function$;
REVOKE ALL ON FUNCTION public.create_buyer_order(uuid, uuid, uuid, text, text, text, numeric, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_buyer_order(uuid, uuid, uuid, text, text, text, numeric, jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.create_order_atomic(p_id uuid, p_tenant_id uuid, p_customer_name text, p_customer_phone text, p_customer_email text, p_total numeric, p_checkout jsonb, p_items jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $guest$
  SELECT public.create_buyer_order(NULL::uuid,p_id,p_tenant_id,p_customer_name,p_customer_phone,
    p_customer_email,p_total,p_checkout,p_items) - 'customer_id';
$guest$;

CREATE OR REPLACE FUNCTION public.create_buyer_appointment(p_customer_id uuid, p_id uuid, p_tenant_id uuid, p_service_id uuid, p_service_name character varying, p_professional_id uuid, p_professional_name character varying, p_customer_name character varying, p_customer_phone character varying, p_customer_email character varying, p_date date, p_start_time character varying, p_duration_minutes integer, p_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
    v_lock_key BIGINT;
    v_phone_key text;
    v_req_start_m INTEGER;
    v_req_end_m INTEGER;
    v_inserted_row public.appointments%ROWTYPE;
    v_h INTEGER;
    v_m INTEGER;
BEGIN

    -- ========================================================
    -- 1. LOCK TRANSACCIONAL
    --
    -- Mismo profesional + misma fecha = mismo lock.
    -- El lock vive únicamente durante la transacción.
    -- ========================================================

    v_lock_key := hashtext(
        p_professional_id::text || ':' || p_date::text
    );

    PERFORM pg_advisory_xact_lock(v_lock_key);

    -- ========================================================
    -- 2. CONVERTIR HORA DE INICIO A MINUTOS
    -- ========================================================

    v_h := split_part(p_start_time, ':', 1)::integer;
    v_m := split_part(p_start_time, ':', 2)::integer;

    v_req_start_m := v_h * 60 + v_m;
    v_req_end_m := v_req_start_m + p_duration_minutes;

    -- ========================================================
    -- 3. COMPROBAR SOLAPAMIENTO CON CITAS
    -- ========================================================

    IF EXISTS (
        SELECT 1
        FROM public.appointments a
        WHERE a.professional_id = p_professional_id
          AND a.date = p_date
          AND a.status IN ('pending', 'confirmed')
          AND (
              v_req_start_m < (
                  split_part(a.start_time, ':', 1)::integer * 60
                  + split_part(a.start_time, ':', 2)::integer
                  + a.duration_minutes
              )
              AND
              v_req_end_m > (
                  split_part(a.start_time, ':', 1)::integer * 60
                  + split_part(a.start_time, ':', 2)::integer
              )
          )
    ) THEN

        RETURN jsonb_build_object(
            'success', false,
            'error', 'OVERLAP_CONFLICT_APPOINTMENT',
            'message',
                'El horario seleccionado ya no está disponible (ha sido reservado por otro cliente).'
        );

    END IF;

    -- ========================================================
    -- 4. COMPROBAR SOLAPAMIENTO CON BLOQUEOS
    -- ========================================================

    IF EXISTS (
        SELECT 1
        FROM public.appointment_blocks b
        WHERE b.professional_id = p_professional_id
          AND b.date = p_date
          AND (
              v_req_start_m < (
                  split_part(b.start_time, ':', 1)::integer * 60
                  + split_part(b.start_time, ':', 2)::integer
                  + b.duration_minutes
              )
              AND
              v_req_end_m > (
                  split_part(b.start_time, ':', 1)::integer * 60
                  + split_part(b.start_time, ':', 2)::integer
              )
          )
    ) THEN

        RETURN jsonb_build_object(
            'success', false,
            'error', 'OVERLAP_CONFLICT_BLOCK',
            'message',
                'El horario seleccionado se encuentra bloqueado por la administración.'
        );

    END IF;

    -- ========================================================
    -- 5. Máximo de tres solicitudes pendientes por comercio y teléfono.
    -- El formato local boliviano y el internacional comparten una clave.
    -- La clave de dos enteros es independiente del bloqueo de profesional.
    -- ========================================================
    v_phone_key := regexp_replace(
        regexp_replace(p_customer_phone, '[^0-9]', '', 'g'), '^591([0-9]{8})$', '\1'
    );
    PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text), hashtext(v_phone_key));

    -- Leer después de adquirir el bloqueo para incluir altas concurrentes ya confirmadas.
    IF EXISTS (
        SELECT 1 FROM public.appointments a
        WHERE a.tenant_id = p_tenant_id
          AND a.status = 'pending'
          AND regexp_replace(
              regexp_replace(a.customer_phone, '[^0-9]', '', 'g'), '^591([0-9]{8})$', '\1'
          ) = v_phone_key
        LIMIT 1 OFFSET 2  -- basta con encontrar la tercera
    ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'PENDING_APPOINTMENT_LIMIT');
    END IF;

    -- ========================================================
    -- 6. INSERT ATÓMICO
    -- ========================================================

    INSERT INTO public.appointments (
        id,
        tenant_id,
        customer_id,
        service_id,
        service_name,
        professional_id,
        professional_name,
        customer_name,
        customer_phone,
        customer_email,
        date,
        start_time,
        duration_minutes,
        status,
        notes
    )
    VALUES (
        COALESCE(p_id, gen_random_uuid()),
        p_tenant_id,
        p_customer_id,
        p_service_id,
        p_service_name,
        p_professional_id,
        p_professional_name,
        p_customer_name,
        p_customer_phone,
        COALESCE(p_customer_email, ''),
        p_date,
        p_start_time,
        p_duration_minutes,
        'pending',
        COALESCE(p_notes, '')
    )
    RETURNING *
    INTO v_inserted_row;

    -- ========================================================
    -- 7. RESPUESTA
    -- ========================================================

    RETURN jsonb_build_object(
        'success', true,
        'appointment', to_jsonb(v_inserted_row)
    );

END;
$function$;
REVOKE ALL ON FUNCTION public.create_buyer_appointment(uuid, uuid, uuid, uuid, character varying, uuid, character varying, character varying, character varying, character varying, date, character varying, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_buyer_appointment(uuid, uuid, uuid, uuid, character varying, uuid, character varying, character varying, character varying, character varying, date, character varying, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.create_appointment_atomic(p_id uuid, p_tenant_id uuid, p_service_id uuid, p_service_name character varying, p_professional_id uuid, p_professional_name character varying, p_customer_name character varying, p_customer_phone character varying, p_customer_email character varying, p_date date, p_start_time character varying, p_duration_minutes integer, p_notes text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $guest$
  SELECT public.create_buyer_appointment(NULL::uuid,p_id,p_tenant_id,p_service_id,p_service_name,
    p_professional_id,p_professional_name,p_customer_name,p_customer_phone,p_customer_email,
    p_date,p_start_time,p_duration_minutes,p_notes) #- '{appointment,customer_id}';
$guest$;

-- Devuelve una página del historial propio. La cuenta se toma de la sesión,
-- incluso si el comprador también administra la tienda. No buscar por teléfono ni correo.
CREATE FUNCTION public.buyer_history(p_kind text, p_tenant_id uuid DEFAULT NULL,
  p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $history$
DECLARE
  buyer uuid := auth.uid();
  entries jsonb;
BEGIN
  IF buyer IS NULL THEN RAISE EXCEPTION 'Sesión requerida' USING ERRCODE='42501'; END IF;
  IF (p_before IS NULL) <> (p_before_id IS NULL) THEN
    RAISE EXCEPTION 'Página no válida' USING ERRCODE='22023';
  END IF;
  IF p_kind = 'orders' THEN
    SELECT jsonb_agg(jsonb_build_object(
      'id',o.id, 'tenantId',o.tenant_id, 'createdAt',o.created_at, 'status',o.status,
      'storeName',coalesce(o.checkout_details->>'storeName',s.name,'Comercio'),
      'orderNumber',o.checkout_details->>'orderNumber', 'total',o.total,
      'deliveryMethod',o.checkout_details->>'deliveryMethod', 'paymentMethod',o.checkout_details->>'paymentMethod',
      'scheduledDate',o.checkout_details->>'scheduledDate', 'scheduledSlot',o.checkout_details->>'scheduledSlot',
      'itemCount',o.checkout_details->'itemCount',
      'items',(SELECT jsonb_agg(jsonb_build_object(
        'productName',i.item_details->>'productName','quantity',i.quantity,'unitPrice',i.unit_price,
        'size',i.item_details->>'selectedSize','color',i.item_details->>'selectedColor'
      ) ORDER BY (i.item_details->>'position')::integer, i.id)
      FROM public.order_items i WHERE i.order_id=o.id AND i.tenant_id=o.tenant_id)
    ) ORDER BY o.created_at DESC,o.id DESC) INTO entries
    FROM (SELECT * FROM public.orders
      WHERE customer_id=buyer AND (p_tenant_id IS NULL OR tenant_id=p_tenant_id)
        AND (p_before IS NULL OR (created_at,id)<(p_before,p_before_id))
      ORDER BY created_at DESC,id DESC LIMIT 21) o
    LEFT JOIN public.stores s ON s.id=o.tenant_id;
  ELSIF p_kind = 'appointments' THEN
    SELECT jsonb_agg(jsonb_build_object(
      'id',a.id, 'tenantId',a.tenant_id, 'createdAt',a.created_at, 'status',a.status,
      'storeName',coalesce(s.name,'Comercio'), 'serviceName',a.service_name,
      'professionalName',a.professional_name,'date',a.date,'time',a.start_time,
      'durationMinutes',a.duration_minutes,'notes',a.notes
    ) ORDER BY a.created_at DESC,a.id DESC) INTO entries
    FROM (SELECT * FROM public.appointments
      WHERE customer_id=buyer AND (p_tenant_id IS NULL OR tenant_id=p_tenant_id)
        AND (p_before IS NULL OR (created_at,id)<(p_before,p_before_id))
      ORDER BY created_at DESC,id DESC LIMIT 21) a
    LEFT JOIN public.stores s ON s.id=a.tenant_id;
  ELSE
    RAISE EXCEPTION 'Tipo no válido' USING ERRCODE='22023';
  END IF;
  entries := coalesce(entries,'[]'::jsonb);
  RETURN jsonb_build_object('buyerId',buyer,'kind',p_kind,'hasMore',jsonb_array_length(entries)>20,
    'entries',CASE WHEN jsonb_array_length(entries)>20 THEN entries - 20 ELSE entries END);
END
$history$;
REVOKE ALL ON FUNCTION public.buyer_history(text,uuid,timestamptz,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_history(text,uuid,timestamptz,uuid) TO authenticated;
