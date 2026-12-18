-- Ampliación aditiva. Sin valores por defecto ni actualización de pedidos anteriores.
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.orders ADD COLUMN checkout_details jsonb;
ALTER TABLE public.order_items ADD COLUMN item_details jsonb;

-- Solo el servidor envía importes y opciones contrastados con el catálogo.
-- La cabecera y todas las líneas se confirman en una única transacción.
CREATE FUNCTION public.create_order_atomic(
  p_id uuid, p_tenant_id uuid, p_customer_name text, p_customer_phone text,
  p_customer_email text, p_total numeric, p_checkout jsonb, p_items jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $order$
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

  INSERT INTO public.orders (id, tenant_id, customer_name, customer_phone, customer_email,
                             status, total, checkout_details)
  VALUES (p_id, p_tenant_id, p_customer_name, p_customer_phone, p_customer_email,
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
    IF NOT FOUND OR saved.checkout_details IS DISTINCT FROM p_checkout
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
    'status', saved.status, 'total', saved.total, 'created_at', saved.created_at,
    'order_number', saved.checkout_details->>'orderNumber', 'item_count', line_count);
END
$order$;

REVOKE ALL ON FUNCTION public.create_order_atomic(uuid,uuid,text,text,text,numeric,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(uuid,uuid,text,text,text,numeric,jsonb,jsonb)
  TO service_role;

NOTIFY pgrst, 'reload schema';
