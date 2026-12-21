-- Comparación de solo lectura con la estructura tras promotion_percentage_limit.
-- Cero filas = controles satisfechos. No se leen registros comerciales ni se invoca ninguna RPC.
WITH tablas AS (
  SELECT oid, relname, relrowsecurity, relforcerowsecurity
  FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p')
), rutinas AS (
  SELECT oid, proname, prosrc, prosecdef FROM pg_proc
  WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
), reglas AS (
  SELECT * FROM pg_policies WHERE schemaname = 'public'
    OR (schemaname = 'storage' AND tablename = 'objects')
), controles (objeto, esperado, actual) AS (
  VALUES
    ('tablas', 12, (SELECT count(*) FROM tablas)),
    ('tablas con RLS', 12, (SELECT count(*) FROM tablas WHERE relrowsecurity AND NOT relforcerowsecurity)),
    ('columnas', 132, (SELECT count(*) FROM pg_attribute WHERE attrelid IN (SELECT oid FROM tablas) AND attnum > 0 AND NOT attisdropped)),
    ('columnas no nulas', 102, (SELECT count(*) FROM pg_attribute WHERE attrelid IN (SELECT oid FROM tablas) AND attnum > 0 AND NOT attisdropped AND attnotnull)),
    ('tipos enumerados', 6, (SELECT count(*) FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype='e')),
    ('restricciones PK/FK/UNIQUE/CHECK', 53, (SELECT count(*) FROM pg_constraint WHERE conrelid IN (SELECT oid FROM tablas) AND contype IN ('p','f','u','c'))),
    ('descuentos positivos y porcentaje limitado', 2, (SELECT count(*) FROM pg_constraint
      WHERE conrelid='public.promotions'::regclass AND contype='c' AND convalidated
        AND ((conname='promotions_discount_value_check' AND pg_get_constraintdef(oid) LIKE '%discount_value > %0%')
          OR (conname='promotions_percentage_limit' AND pg_get_constraintdef(oid) LIKE '%percentage%discount_value <= %100%')))),
    ('claves foráneas', 17, (SELECT count(*) FROM pg_constraint WHERE conrelid IN (SELECT oid FROM tablas) AND contype='f')),
    ('protección de categorías con productos', 1, (
      SELECT count(*) FROM pg_constraint c
      WHERE c.conrelid='public.products'::regclass AND c.conname='products_category_id_fkey'
        AND c.contype='f' AND c.confrelid='public.categories'::regclass
        AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=c.conrelid AND attname='category_id')]
        AND c.confkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=c.confrelid AND attname='id')]
        AND c.confdeltype='a' AND NOT c.condeferrable AND c.convalidated
    )),
    ('índices', 46, (SELECT count(*) FROM pg_indexes WHERE schemaname='public')),
    ('funciones públicas', 13, (SELECT count(*) FROM rutinas)),
    ('servicio y agenda con permisos de la sesión', 1, (SELECT count(*) FROM rutinas
      WHERE oid=to_regprocedure('public.save_service_assignments(jsonb,timestamptz,jsonb)')
        AND NOT prosecdef AND has_function_privilege('authenticated',oid,'EXECUTE')
        AND NOT has_function_privilege('anon',oid,'EXECUTE'))),
    ('disparadores activos', 18, (SELECT count(*) FROM pg_trigger WHERE tgrelid IN (SELECT oid FROM tablas) AND NOT tgisinternal AND tgenabled='O')),
    ('políticas public', 43, (SELECT count(*) FROM reglas WHERE schemaname='public')),
    ('políticas storage.objects', 10, (SELECT count(*) FROM reglas WHERE schemaname='storage')),
    ('protección de fotos de productos', 1, (SELECT count(*) FROM reglas
      WHERE schemaname='storage' AND tablename='objects' AND policyname='product_images_protect_references'
      AND cmd='DELETE' AND permissive='RESTRICTIVE' AND 'authenticated'=ANY(roles)
      AND qual LIKE '%product_image_state%')),
    ('consulta de referencias de fotos', 2, (SELECT count(*) FROM pg_proc
      WHERE ((oid=to_regprocedure('public.product_image_cleanup_state(text)') AND NOT prosecdef)
        OR (oid=to_regprocedure('maxinego_internal.product_image_state(text)') AND prosecdef))
      AND 'search_path=pg_catalog'=ANY(proconfig)
      AND has_function_privilege('authenticated',oid,'EXECUTE')
      AND NOT has_function_privilege('anon',oid,'EXECUTE'))),
    ('acceso a pagos de suscripción', 1, (SELECT count(*) FROM tablas WHERE oid=to_regclass('public.subscription_payments')
      AND relrowsecurity AND NOT has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE')
      AND NOT has_table_privilege('authenticated',oid,'DELETE,TRUNCATE,INSERT,UPDATE')
      AND has_table_privilege('authenticated',oid,'SELECT')
      AND has_column_privilege('authenticated',oid,'reference','INSERT')
      AND NOT has_column_privilege('authenticated',oid,'status','INSERT')
      AND has_column_privilege('authenticated',oid,'status','UPDATE')
      AND NOT has_column_privilege('authenticated',oid,'amount','UPDATE'))),
    ('renovación calculada por Supabase', 1, (SELECT count(*) FROM pg_attribute a
      WHERE a.attrelid=to_regclass('public.subscription_payments') AND a.attname='renewal_on'
        AND a.atttypid='date'::regtype AND a.attgenerated='s' AND NOT a.attisdropped
        AND has_column_privilege('authenticated',a.attrelid,'renewal_on','SELECT')
        AND NOT has_column_privilege('authenticated',a.attrelid,'renewal_on','INSERT,UPDATE'))),
    ('inicio de período asignado por la verificación', 1, (SELECT count(*) FROM pg_attribute a
      WHERE a.attrelid=to_regclass('public.subscription_payments') AND a.attname='period_started_on'
        AND a.atttypid='date'::regtype AND NOT a.attisdropped
        AND has_column_privilege('authenticated',a.attrelid,'period_started_on','SELECT')
        AND NOT has_column_privilege('authenticated',a.attrelid,'period_started_on','INSERT,UPDATE'))),
    ('políticas de pagos', 3, (SELECT count(*) FROM reglas WHERE schemaname='public'
      AND tablename='subscription_payments' AND policyname IN ('subscription_read','subscription_report','subscription_review'))),
    ('auditoría de pagos', 1, (SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
      WHERE t.tgrelid=to_regclass('public.subscription_payments') AND t.tgenabled='O'
        AND t.tgname='trg_subscription_payment' AND NOT p.prosecdef AND 'search_path=pg_catalog'=ANY(p.proconfig))),
    ('disponibilidad del servicio al reservar', 1, (SELECT count(*) FROM pg_trigger t
      JOIN pg_proc p ON p.oid=t.tgfoid
      WHERE p.oid=to_regprocedure('maxinego_internal.guard_appointment_service()')
        AND NOT p.prosecdef AND 'search_path=pg_catalog'=ANY(p.proconfig)
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND p.prosrc LIKE '%p.is_available IS TRUE%' AND p.prosrc LIKE '%FOR SHARE%'
        AND t.tgenabled='O' AND NOT t.tgisinternal
        AND t.tgrelid='public.appointments'::regclass AND t.tgname='trg_guard_appointment_service')),
    ('historial de profesionales protegido', 2, (SELECT count(*) FROM pg_constraint
      WHERE conrelid IN ('public.appointments'::regclass,'public.appointment_blocks'::regclass)
      AND confrelid='public.professionals'::regclass AND confdeltype='r' AND convalidated)),
    ('horario individual válido', 1, (SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON t.tgfoid=p.oid
      WHERE t.tgname='trg_guard_professional_schedule' AND t.tgenabled='O'
      AND t.tgrelid='public.professionals'::regclass AND NOT p.prosecdef AND 'search_path=pg_catalog'=ANY(p.proconfig))),
    ('asignación vigente al reservar', 1, (SELECT count(*) FROM pg_proc WHERE
      oid=to_regprocedure('maxinego_internal.guard_appointment_service()')
      AND prosrc LIKE '%NEW.service_id=ANY(f.service_ids)%' AND prosrc LIKE '%APPOINTMENT_SCHEDULE_CHANGED%')),
    ('intervalos nocturnos', 1, (SELECT count(*) FROM rutinas WHERE proname='get_public_occupied_intervals'
      AND prosrc LIKE '%greatest(start_at, p_date::timestamp)%')),
    ('protección de citas y bloqueos', 2, (SELECT count(*) FROM pg_trigger t
      JOIN pg_proc p ON p.oid=t.tgfoid
      WHERE p.oid=to_regprocedure('maxinego_internal.guard_appointment_block_overlap()')
        AND NOT p.prosecdef AND 'search_path=pg_catalog'=ANY(p.proconfig)
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND t.tgenabled='O' AND NOT t.tgisinternal
        AND ((t.tgrelid='public.appointments'::regclass AND t.tgname='trg_guard_active_appointment')
          OR (t.tgrelid='public.appointment_blocks'::regclass AND t.tgname='trg_guard_appointment_block')))),
    ('tráfico con permisos limitados', 1, (SELECT count(*) FROM rutinas
      WHERE oid=to_regprocedure('public.record_store_traffic(uuid,uuid,uuid,uuid)') AND NOT prosecdef
        AND has_function_privilege('service_role',oid,'EXECUTE')
        AND NOT has_function_privilege('anon',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE')
        AND NOT has_any_column_privilege('anon',to_regclass('public.store_traffic'),'SELECT,INSERT,UPDATE')
        AND NOT has_any_column_privilege('authenticated',to_regclass('public.store_traffic'),'INSERT,UPDATE'))),
    ('estadísticas con sesión', 1, (SELECT count(*) FROM rutinas
      WHERE oid=to_regprocedure('public.store_analytics(uuid)') AND NOT prosecdef
        AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE'))),
    ('plan_id obligatorio de tipo text', 1, (SELECT count(*) FROM pg_attribute WHERE attrelid=to_regclass('public.stores') AND attname='plan_id' AND attnotnull AND atttypid='text'::regtype AND NOT attisdropped)),
    ('fecha de actualización de tiendas', 1, (SELECT count(*) FROM pg_trigger
      WHERE tgrelid='public.stores'::regclass AND tgname='trg_stores_updated_at'
      AND tgenabled='O' AND tgfoid=to_regprocedure('public.update_updated_at_column()'))),
    ('disparadores de plan', 2, (SELECT count(*) FROM pg_trigger t JOIN rutinas r ON t.tgfoid=r.oid
      WHERE tgrelid=to_regclass('public.stores') AND tgenabled='O'
      AND r.proname='require_authorized_store_plan_write' AND NOT r.prosecdef
      AND t.tgenabled='O' AND tgname IN ('stores_plan_protected_on_update','stores_plan_required_on_insert'))),
    ('campos de compra opcionales', 2, (SELECT count(*) FROM pg_attribute WHERE
      (attrelid,attname) IN ((to_regclass('public.orders'),'checkout_details'),(to_regclass('public.order_items'),'item_details'))
      AND atttypid='jsonb'::regtype AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped)),
    ('alta de pedidos reservada al servidor', 1, (SELECT count(*) FROM rutinas
      WHERE oid=to_regprocedure('public.create_order_atomic(uuid,uuid,text,text,text,numeric,jsonb,jsonb)')
      AND NOT prosecdef AND has_function_privilege('service_role',oid,'EXECUTE')
      AND NOT has_function_privilege('anon',oid,'EXECUTE')
      AND NOT has_function_privilege('authenticated',oid,'EXECUTE'))),
    ('función de creación de citas', 1, (SELECT count(*) FROM rutinas WHERE proname='create_buyer_appointment'
      AND NOT prosecdef AND prosrc LIKE '%pg_advisory_xact_lock%' AND prosrc LIKE '%hashtext%'
      AND prosrc LIKE '%RETURNING%')),
    ('límite de pendientes por comercio y teléfono', 1, (SELECT count(*) FROM rutinas
      WHERE proname='create_buyer_appointment' AND prosrc LIKE '%PENDING_APPOINTMENT_LIMIT%'
      AND prosrc LIKE '%pg_advisory_xact_lock(hashtext(p_tenant_id::text), hashtext(v_phone_key))%'
      AND prosrc LIKE '%a.status = ''pending''%' AND prosrc LIKE '%LIMIT 1 OFFSET 2%')),
    ('agenda reservada al servidor', 2, (SELECT count(*) FROM rutinas
      WHERE proname IN ('create_appointment_atomic','get_public_occupied_intervals')
      AND has_function_privilege('service_role',oid,'EXECUTE')
      AND NOT has_function_privilege('anon',oid,'EXECUTE')
      AND NOT has_function_privilege('authenticated',oid,'EXECUTE'))),
    ('altas de comprador reservadas al servidor', 2, (SELECT count(*) FROM rutinas
      WHERE proname IN ('create_buyer_order','create_buyer_appointment') AND NOT prosecdef
      AND has_function_privilege('service_role',oid,'EXECUTE')
      AND NOT has_function_privilege('anon',oid,'EXECUTE')
      AND NOT has_function_privilege('authenticated',oid,'EXECUTE'))),
    ('historial de la cuenta actual', 1, (SELECT count(*) FROM rutinas
      WHERE proname='buyer_history' AND NOT prosecdef AND prosrc LIKE '%auth.uid()%'
      AND prosrc LIKE '%subtotal%' AND prosrc LIKE '%discount%' AND prosrc LIKE '%shippingCost%' AND prosrc LIKE '%paymentMethod%'
      AND NOT has_function_privilege('anon',oid,'EXECUTE') AND has_function_privilege('authenticated',oid,'EXECUTE'))),
    ('titular inmutable', 2, (SELECT count(*) FROM pg_trigger WHERE tgenabled='O'
      AND tgname IN ('orders_keep_buyer','appointments_keep_buyer') AND tgrelid IN (SELECT oid FROM tablas))),
    ('políticas de citas del comprador', 2, (SELECT count(*) FROM reglas WHERE schemaname='public'
      AND tablename='appointments' AND policyname IN ('appointments_customer_select','appointments_no_client_assignment'))),
    ('funciones privilegiadas expuestas', 0, (SELECT count(*) FROM rutinas WHERE prosecdef AND
      (has_function_privilege('anon',oid,'EXECUTE') OR has_function_privilege('authenticated',oid,'EXECUTE')))),
    ('auxiliares internos de RLS', 3, (SELECT count(*) FROM pg_proc
      WHERE pronamespace=to_regnamespace('maxinego_internal')
      AND proname IN ('get_user_tenant_ids','is_superadmin','is_tenant_admin')
      AND has_function_privilege('authenticated',oid,'EXECUTE')
      AND has_function_privilege('anon',oid,'EXECUTE') = (proname='get_user_tenant_ids'))),
    ('ruta fija de actualización', 1, (SELECT count(*) FROM pg_proc
      WHERE oid=to_regprocedure('public.update_updated_at_column()')
      AND 'search_path=pg_catalog'=ANY(proconfig))),
    ('lectura anónima de profesionales y promociones', 0, (SELECT count(*) FROM reglas
      WHERE schemaname='public' AND tablename IN ('professionals','promotions')
      AND cmd IN ('SELECT','ALL') AND roles && ARRAY['anon','public']::name[])),
    ('políticas históricas ausentes', 0, (SELECT count(*) FROM reglas WHERE policyname IN
      ('product_images_tenant_modify','professionals_public_read','promotions_public_read'))),
    ('función retirada', 0, (SELECT count(*) FROM rutinas WHERE proname='is_tenant_member')),
    ('disparador de RLS', 1, (SELECT count(*) FROM pg_event_trigger WHERE evtname='ensure_rls'
      AND evtfoid=to_regprocedure('public.rls_auto_enable()') AND evtenabled='O'))
), buckets (id, publico, limite, formatos) AS (
  VALUES
    ('platform-metrics', false, NULL::bigint, NULL::text[]),
    ('product-images', true, 5242880, ARRAY['image/png','image/jpeg','image/webp']),
    ('receipts', false, 10485760, ARRAY['image/png','image/jpeg','image/webp','application/pdf']),
    ('store-logos', true, 2097152, ARRAY['image/png','image/jpeg','image/webp','image/svg+xml'])
)
SELECT objeto, esperado, actual FROM controles WHERE esperado IS DISTINCT FROM actual
UNION ALL
SELECT 'storage.buckets / ' || coalesce(b.id, s.id), (b.id IS NOT NULL)::int, (b.id IS NULL)::int
FROM buckets b FULL JOIN storage.buckets s ON s.id=b.id
WHERE s.id IS NULL OR b.id IS NULL OR s.name IS DISTINCT FROM b.id OR s.public IS DISTINCT FROM b.publico
  OR s.file_size_limit IS DISTINCT FROM b.limite OR s.allowed_mime_types IS DISTINCT FROM b.formatos
ORDER BY 1;
