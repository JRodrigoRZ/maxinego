-- Añadir los importes originales al historial propio. Conservar permisos y paginación.
SET LOCAL lock_timeout = '4s';
CREATE OR REPLACE FUNCTION public.buyer_history(p_kind text, p_tenant_id uuid DEFAULT NULL,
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
      'subtotal',o.checkout_details->'subtotal', 'discount',o.checkout_details->'discount',
        'shippingCost',o.checkout_details->'shippingCost',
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
