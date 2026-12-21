-- Maxinego · Estructura de CentralBo, PostgreSQL 17.6 · 2026-12-19
-- Solo referencia y reconstrucción en una base VACÍA con Auth y Storage.
-- NO aplicar en CentralBo. No es una migración. Se revierte por defecto.
-- Las concesiones documentan el estado observado, no una recomendación de acceso.
BEGIN;
SET LOCAL search_path = public, extensions;

DO $guard$
BEGIN
  IF EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace
             AND relkind IN ('r','p','v','m','f','S')) THEN
    RAISE EXCEPTION 'La reconstrucción exige un esquema public vacío';
  END IF;
END
$guard$;

-- Tipos
CREATE TYPE public.category_status AS ENUM ('activo', 'inactivo');
CREATE TYPE public.order_status AS ENUM ('pendiente', 'recibido', 'pagado', 'en_preparacion', 'despachado', 'completado', 'cancelado');
CREATE TYPE public.product_status AS ENUM ('activo', 'inactivo', 'borrador');
CREATE TYPE public.store_status AS ENUM ('activo', 'inactivo', 'suspendido', 'prueba');
CREATE TYPE public.store_type AS ENUM ('general', 'restaurante', 'moda', 'servicios');
CREATE TYPE public.store_user_role AS ENUM ('admin', 'staff', 'superadmin');

-- Tablas y restricciones locales. Las claves foráneas se crean al final.

CREATE TABLE public.stores (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name character varying(255) NOT NULL,
  slug character varying(255),
  store_type store_type DEFAULT 'general'::store_type NOT NULL,
  status store_status DEFAULT 'prueba'::store_status NOT NULL,
  logo_url text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  profile jsonb DEFAULT '{}'::jsonb,
  appearance jsonb DEFAULT '{}'::jsonb,
  schedule jsonb DEFAULT '[]'::jsonb,
  shipping jsonb DEFAULT '{}'::jsonb,
  scheduled_orders jsonb DEFAULT '{}'::jsonb,
  payment_settings jsonb DEFAULT '{}'::jsonb,
  vertical_config jsonb DEFAULT '{}'::jsonb,
  plan_id text NOT NULL,
  CONSTRAINT stores_pkey PRIMARY KEY (id),
  CONSTRAINT stores_plan_id_check CHECK ((plan_id = ANY (ARRAY['free'::text, 'basic'::text, 'pro'::text]))),
  CONSTRAINT stores_slug_key UNIQUE (slug)
);
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.store_users (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role store_user_role DEFAULT 'admin'::store_user_role NOT NULL,
  full_name character varying(255),
  email character varying(255),
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT store_users_pkey PRIMARY KEY (id),
  CONSTRAINT uq_tenant_user UNIQUE (tenant_id, user_id)
);
ALTER TABLE public.store_users ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.categories (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  name character varying(255) NOT NULL,
  status category_status DEFAULT 'activo'::category_status NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT categories_pkey PRIMARY KEY (id)
);
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.products (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  category_id uuid,
  name character varying(255) NOT NULL,
  description text,
  price numeric(12,2) NOT NULL,
  is_available boolean DEFAULT true NOT NULL,
  image_url text,
  status product_status DEFAULT 'activo'::product_status NOT NULL,
  attributes jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT products_pkey PRIMARY KEY (id),
  CONSTRAINT products_price_check CHECK ((price >= (0)::numeric))
);
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  customer_id uuid,
  customer_name character varying(255),
  customer_email character varying(255),
  customer_phone character varying(50),
  status order_status DEFAULT 'pendiente'::order_status NOT NULL,
  total numeric(12,2) DEFAULT 0.00 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  checkout_details jsonb,
  CONSTRAINT orders_pkey PRIMARY KEY (id),
  CONSTRAINT orders_total_check CHECK ((total >= (0)::numeric))
);
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.order_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  item_details jsonb,
  CONSTRAINT order_items_pkey PRIMARY KEY (id),
  CONSTRAINT order_items_quantity_check CHECK ((quantity > 0)),
  CONSTRAINT order_items_unit_price_check CHECK ((unit_price >= (0)::numeric))
);
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.professionals (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  name character varying(150) NOT NULL,
  specialty character varying(150),
  phone character varying(50),
  avatar_url text,
  is_active boolean DEFAULT true NOT NULL,
  service_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  schedule jsonb DEFAULT '[]'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT professionals_pkey PRIMARY KEY (id)
);
ALTER TABLE public.professionals ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.appointments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  service_id uuid NOT NULL,
  service_name character varying(255) NOT NULL,
  professional_id uuid NOT NULL,
  professional_name character varying(150) NOT NULL,
  customer_name character varying(150) NOT NULL,
  customer_phone character varying(50) NOT NULL,
  customer_email character varying(150) DEFAULT ''::character varying NOT NULL,
  date date NOT NULL,
  start_time character varying(10) NOT NULL,
  duration_minutes integer DEFAULT 60 NOT NULL,
  status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
  notes text DEFAULT ''::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT appointments_duration_minutes_check CHECK ((duration_minutes > 0)),
  CONSTRAINT appointments_pkey PRIMARY KEY (id),
  CONSTRAINT appointments_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'confirmed'::character varying, 'rejected'::character varying])::text[])))
);
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.appointment_blocks (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  professional_id uuid NOT NULL,
  date date NOT NULL,
  start_time character varying(10) NOT NULL,
  duration_minutes integer DEFAULT 60 NOT NULL,
  reason character varying(255) DEFAULT ''::character varying NOT NULL,
  is_external boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT appointment_blocks_duration_minutes_check CHECK ((duration_minutes > 0)),
  CONSTRAINT appointment_blocks_pkey PRIMARY KEY (id)
);
ALTER TABLE public.appointment_blocks ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.promotions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL,
  code character varying(50) NOT NULL,
  discount_type character varying(20) NOT NULL,
  discount_value numeric(10,2) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  min_purchase numeric(10,2) DEFAULT 0 NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  CONSTRAINT chk_promotions_dates CHECK ((end_date >= start_date)),
  CONSTRAINT promotions_discount_type_check CHECK (((discount_type)::text = ANY ((ARRAY['percentage'::character varying, 'fixed'::character varying])::text[]))),
  CONSTRAINT promotions_discount_value_check CHECK ((discount_value > (0)::numeric)),
  CONSTRAINT promotions_percentage_limit CHECK (
    discount_value <> 'NaN'::numeric AND (discount_type <> 'percentage' OR discount_value <= 100)
  ),
  CONSTRAINT promotions_min_purchase_check CHECK ((min_purchase >= (0)::numeric)),
  CONSTRAINT promotions_pkey PRIMARY KEY (id),
  CONSTRAINT uq_promotions_tenant_code UNIQUE (tenant_id, code)
);
ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.appointment_blocks
  ADD CONSTRAINT appointment_blocks_professional_id_fkey FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_blocks
  ADD CONSTRAINT appointment_blocks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_professional_id_fkey FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE RESTRICT;

ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_service_id_fkey FOREIGN KEY (service_id) REFERENCES products(id) ON DELETE RESTRICT;

ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.categories
  ADD CONSTRAINT categories_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;

ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;

ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.products
  ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE NO ACTION NOT DEFERRABLE;

ALTER TABLE public.products
  ADD CONSTRAINT products_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.professionals
  ADD CONSTRAINT professionals_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.promotions
  ADD CONSTRAINT promotions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

ALTER TABLE public.store_users
  ADD CONSTRAINT store_users_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES stores(id) ON DELETE CASCADE;

-- Índices adicionales a los de unicidad y claves primarias
CREATE INDEX idx_appointment_blocks_prof_date ON public.appointment_blocks USING btree (professional_id, date);
CREATE INDEX idx_appointment_blocks_tenant_id ON public.appointment_blocks USING btree (tenant_id);
CREATE INDEX idx_appointments_prof_date ON public.appointments USING btree (professional_id, date);
CREATE INDEX idx_appointments_tenant_date ON public.appointments USING btree (tenant_id, date);
CREATE INDEX idx_appointments_tenant_id ON public.appointments USING btree (tenant_id);
CREATE INDEX idx_categories_tenant ON public.categories USING btree (tenant_id);
CREATE INDEX idx_categories_tenant_status ON public.categories USING btree (tenant_id, status);
CREATE INDEX idx_order_items_order ON public.order_items USING btree (order_id);
CREATE INDEX idx_order_items_product ON public.order_items USING btree (product_id);
CREATE INDEX idx_order_items_tenant ON public.order_items USING btree (tenant_id);
CREATE INDEX idx_orders_customer ON public.orders USING btree (customer_id);
CREATE INDEX idx_orders_tenant ON public.orders USING btree (tenant_id);
CREATE INDEX idx_orders_tenant_created ON public.orders USING btree (tenant_id, created_at DESC);
CREATE INDEX idx_orders_tenant_status ON public.orders USING btree (tenant_id, status);
CREATE INDEX idx_products_attributes ON public.products USING gin (attributes);
CREATE INDEX idx_products_tenant ON public.products USING btree (tenant_id);
CREATE INDEX idx_products_tenant_category ON public.products USING btree (tenant_id, category_id);
CREATE INDEX idx_products_tenant_status ON public.products USING btree (tenant_id, status);
CREATE INDEX professionals_tenant_active_idx ON public.professionals USING btree (tenant_id, is_active);
CREATE INDEX professionals_tenant_id_idx ON public.professionals USING btree (tenant_id);
CREATE INDEX idx_promotions_tenant_active ON public.promotions USING btree (tenant_id, is_active);
CREATE INDEX idx_promotions_tenant_id ON public.promotions USING btree (tenant_id);
CREATE INDEX idx_store_users_role ON public.store_users USING btree (tenant_id, role);
CREATE INDEX idx_store_users_tenant ON public.store_users USING btree (tenant_id);
CREATE INDEX idx_store_users_user ON public.store_users USING btree (user_id);

-- Funciones de la aplicación. El SELECT de permisos se comprueba aparte.

-- Solo las nuevas operaciones con sesión verificada reciben un titular.
-- Los registros de invitado permanecen sin asignar.
ALTER TABLE public.appointments ADD COLUMN customer_id uuid;
CREATE INDEX appointments_customer_history ON public.appointments (customer_id, created_at DESC, id DESC)
  WHERE customer_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.create_buyer_appointment(p_customer_id uuid, p_id uuid, p_tenant_id uuid, p_service_id uuid, p_service_name character varying, p_professional_id uuid, p_professional_name character varying, p_customer_name character varying, p_customer_phone character varying, p_customer_email character varying, p_date date, p_start_time character varying, p_duration_minutes integer, p_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_phone_key text;
  v_inserted_row public.appointments%ROWTYPE;
  starts_at timestamp;
  ends_at timestamp;
BEGIN
  -- Una sola clave por profesional también serializa franjas de días distintos.
  PERFORM pg_advisory_xact_lock(hashtext(p_professional_id::text)::bigint);
  IF p_start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR p_duration_minutes NOT BETWEEN 1 AND 1440 THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='APPOINTMENT_SCHEDULE_CHANGED';
  END IF;
  starts_at := p_date + p_start_time::time;
  ends_at := starts_at + make_interval(mins => p_duration_minutes);

  IF EXISTS (
    SELECT FROM public.appointments a
    WHERE a.professional_id=p_professional_id AND a.status IN ('pending','confirmed')
      AND a.date + a.start_time::time < ends_at
      AND a.date + a.start_time::time + make_interval(mins => a.duration_minutes) > starts_at
  ) THEN
    RETURN jsonb_build_object('success',false,'error','OVERLAP_CONFLICT_APPOINTMENT',
      'message','Ese turno ya fue reservado. Selecciona otro horario.');
  END IF;
  IF EXISTS (
    SELECT FROM public.appointment_blocks b
    WHERE b.professional_id=p_professional_id
      AND b.date + b.start_time::time < ends_at
      AND b.date + b.start_time::time + make_interval(mins => b.duration_minutes) > starts_at
  ) THEN
    RETURN jsonb_build_object('success',false,'error','OVERLAP_CONFLICT_BLOCK',
      'message','Ese horario está bloqueado. Selecciona otro turno.');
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

CREATE FUNCTION public.get_public_occupied_intervals(p_tenant_id uuid, p_professional_id uuid, p_date date)
 RETURNS TABLE(start_time character varying, duration_minutes integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN

    -- Validar tienda activa o en prueba.
    IF NOT EXISTS (
        SELECT 1
        FROM public.stores s
        WHERE s.id = p_tenant_id
          AND s.status IN ('activo', 'prueba')
    ) THEN
        RETURN;
    END IF;

    -- Validar profesional perteneciente al tenant y activo.
    IF NOT EXISTS (
        SELECT 1
        FROM public.professionals p
        WHERE p.id = p_professional_id
          AND p.tenant_id = p_tenant_id
          AND p.is_active = true
    ) THEN
        RETURN;
    END IF;

  -- Devolver únicamente la porción del intervalo dentro del día solicitado.
  RETURN QUERY
  WITH events AS (
    SELECT a.date + a.start_time::time AS start_at, a.duration_minutes AS mins
      FROM public.appointments a
      WHERE a.tenant_id=p_tenant_id AND a.professional_id=p_professional_id
        AND a.status IN ('pending','confirmed') AND a.date <= p_date
    UNION ALL
    SELECT b.date + b.start_time::time, b.duration_minutes
      FROM public.appointment_blocks b
      WHERE b.tenant_id=p_tenant_id AND b.professional_id=p_professional_id AND b.date <= p_date
  ), clipped AS (
    SELECT greatest(start_at, p_date::timestamp) AS lo,
      least(start_at + make_interval(mins => mins), (p_date+1)::timestamp) AS hi
    FROM events
  )
  SELECT to_char(lo,'HH24:MI')::varchar, (extract(epoch FROM hi-lo)/60)::integer
  FROM clipped WHERE hi > lo;

END;
$function$;

CREATE FUNCTION public.get_user_tenant_ids()
 RETURNS TABLE(tenant_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    RETURN QUERY
    SELECT su.tenant_id
    FROM store_users su
    WHERE su.user_id = auth.uid()
      AND su.is_active = TRUE;
END;
$function$;

CREATE FUNCTION public.is_superadmin()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.store_users AS su
        WHERE su.user_id = auth.uid()
          AND su.role::text = 'superadmin'
          AND su.is_active IS TRUE
    );
END;
$function$;

CREATE FUNCTION public.is_tenant_admin(check_tenant_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    RETURN (
        is_superadmin()
        OR EXISTS (
            SELECT 1
            FROM store_users su
            WHERE su.tenant_id = check_tenant_id
              AND su.user_id = auth.uid()
              AND su.role IN ('admin', 'superadmin')
              AND su.is_active = TRUE
        )
    );
END;
$function$;

CREATE FUNCTION public.require_authorized_store_plan_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
    IF CURRENT_USER <> 'service_role' THEN
        RAISE EXCEPTION 'El plan del comercio requiere una operación administrativa autorizada.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.plan_id IS NULL THEN
        RAISE EXCEPTION 'El plan del comercio es obligatorio para el alta o cambio de plan.'
            USING ERRCODE = '23502';
    END IF;

    RETURN NULL;
END;
$function$;

CREATE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;

-- Solo el servidor envía importes y opciones contrastados con el catálogo.
-- La cabecera y todas las líneas se confirman en una única transacción.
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

REVOKE ALL ON FUNCTION public.create_order_atomic(uuid,uuid,text,text,text,numeric,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(uuid,uuid,text,text,text,numeric,jsonb,jsonb)
  TO service_role;

-- Disparadores de filas
CREATE TRIGGER professionals_updated_at BEFORE UPDATE ON public.professionals FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER stores_plan_protected_on_update AFTER UPDATE ON public.stores FOR EACH ROW WHEN ((old.plan_id IS DISTINCT FROM new.plan_id)) EXECUTE FUNCTION require_authorized_store_plan_write();
CREATE TRIGGER stores_plan_required_on_insert AFTER INSERT ON public.stores FOR EACH ROW EXECUTE FUNCTION require_authorized_store_plan_write();
CREATE TRIGGER trg_appointment_blocks_updated_at BEFORE UPDATE ON public.appointment_blocks FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_promotions_updated_at BEFORE UPDATE ON public.promotions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_store_users_updated_at BEFORE UPDATE ON public.store_users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_stores_updated_at BEFORE UPDATE ON public.stores FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Acceso a filas. Las políticas públicas de profesionales y promociones
-- de los scripts antiguos no están presentes en el catálogo actual.

CREATE POLICY appointment_blocks_tenant_delete ON public.appointment_blocks
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY appointment_blocks_tenant_insert ON public.appointment_blocks
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY appointment_blocks_tenant_select ON public.appointment_blocks
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY appointment_blocks_tenant_update ON public.appointment_blocks
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()))
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY appointments_tenant_delete ON public.appointments
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY appointments_tenant_insert ON public.appointments
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((((status)::text = 'pending'::text) AND ((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin())));

CREATE POLICY appointments_tenant_select ON public.appointments
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY appointments_tenant_update ON public.appointments
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()))
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY categories_public_read ON public.categories
  AS PERMISSIVE FOR SELECT TO anon, authenticated
  USING (((status = 'activo'::category_status) AND (EXISTS ( SELECT 1
   FROM stores s
  WHERE ((s.id = categories.tenant_id) AND (s.status = ANY (ARRAY['activo'::store_status, 'prueba'::store_status])))))));

CREATE POLICY categories_tenant_delete ON public.categories
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY categories_tenant_insert ON public.categories
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY categories_tenant_select ON public.categories
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY categories_tenant_update ON public.categories
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()))
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY order_items_customer_select ON public.order_items
  AS PERMISSIVE FOR SELECT TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.customer_id = auth.uid())))));

CREATE POLICY order_items_tenant_select ON public.order_items
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY orders_customer_select ON public.orders
  AS PERMISSIVE FOR SELECT TO authenticated
  USING ((customer_id = auth.uid()));

CREATE POLICY orders_tenant_select ON public.orders
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY orders_tenant_update ON public.orders
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()))
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY products_public_read ON public.products
  AS PERMISSIVE FOR SELECT TO anon, authenticated
  USING (((status = 'activo'::product_status) AND (is_available = true) AND (EXISTS ( SELECT 1
   FROM stores s
  WHERE ((s.id = products.tenant_id) AND (s.status = ANY (ARRAY['activo'::store_status, 'prueba'::store_status])))))));

CREATE POLICY products_tenant_delete ON public.products
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY products_tenant_insert ON public.products
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY products_tenant_select ON public.products
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY products_tenant_update ON public.products
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()))
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY professionals_delete ON public.professionals
  AS PERMISSIVE FOR DELETE TO authenticated
  USING ((is_tenant_admin(tenant_id) OR is_superadmin()));

CREATE POLICY professionals_insert ON public.professionals
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((is_tenant_admin(tenant_id) OR is_superadmin()));

CREATE POLICY professionals_select ON public.professionals
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY professionals_update ON public.professionals
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((is_tenant_admin(tenant_id) OR is_superadmin()))
  WITH CHECK ((is_tenant_admin(tenant_id) OR is_superadmin()));

CREATE POLICY promotions_tenant_delete ON public.promotions
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY promotions_tenant_insert ON public.promotions
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY promotions_tenant_select ON public.promotions
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY promotions_tenant_update ON public.promotions
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()))
  WITH CHECK (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY store_users_tenant_select ON public.store_users
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((tenant_id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY stores_public_read ON public.stores
  AS PERMISSIVE FOR SELECT TO anon, authenticated
  USING ((status = ANY (ARRAY['activo'::store_status, 'prueba'::store_status])));

CREATE POLICY stores_superadmin_delete ON public.stores
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_superadmin());

CREATE POLICY stores_superadmin_insert ON public.stores
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_superadmin());

CREATE POLICY stores_tenant_select ON public.stores
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY stores_tenant_update ON public.stores
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()))
  WITH CHECK (((id IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin()));

CREATE POLICY product_images_public_read ON storage.objects
  AS PERMISSIVE FOR SELECT TO anon, authenticated
  USING ((bucket_id = 'product-images'::text));

CREATE POLICY product_images_tenant_delete ON storage.objects
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (((bucket_id = 'product-images'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids.tenant_id
   FROM get_user_tenant_ids() get_user_tenant_ids(tenant_id))) OR is_superadmin())));

CREATE POLICY product_images_tenant_upload ON storage.objects
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((bucket_id = 'product-images'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin())));

CREATE POLICY receipts_tenant_read ON storage.objects
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((bucket_id = 'receipts'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR is_superadmin())));

CREATE POLICY receipts_upload ON storage.objects
  AS PERMISSIVE FOR INSERT TO anon, authenticated
  WITH CHECK (((bucket_id = 'receipts'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids() AS get_user_tenant_ids)) OR (EXISTS ( SELECT 1
   FROM stores s
  WHERE ((s.id = ((storage.foldername((s.name)::text))[1])::uuid) AND (s.status = ANY (ARRAY['activo'::store_status, 'prueba'::store_status]))))))));

CREATE POLICY store_logos_public_read ON storage.objects
  AS PERMISSIVE FOR SELECT TO anon, authenticated
  USING ((bucket_id = 'store-logos'::text));

CREATE POLICY store_logos_tenant_delete ON storage.objects
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (((bucket_id = 'store-logos'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids.tenant_id
   FROM get_user_tenant_ids() get_user_tenant_ids(tenant_id))) OR is_superadmin())));

CREATE POLICY store_logos_tenant_modify ON storage.objects
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((bucket_id = 'store-logos'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids.tenant_id
   FROM get_user_tenant_ids() get_user_tenant_ids(tenant_id))) OR is_superadmin())))
  WITH CHECK (((bucket_id = 'store-logos'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids.tenant_id
   FROM get_user_tenant_ids() get_user_tenant_ids(tenant_id))) OR is_superadmin())));

CREATE POLICY store_logos_tenant_upload ON storage.objects
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((bucket_id = 'store-logos'::text) AND ((((storage.foldername(name))[1])::uuid IN ( SELECT get_user_tenant_ids.tenant_id
   FROM get_user_tenant_ids() get_user_tenant_ids(tenant_id))) OR is_superadmin())));

-- Permisos directos observados para los roles de la aplicación (PostgreSQL 17+).
-- No usar estas concesiones como parche de seguridad sobre una instalación existente.

REVOKE ALL ON TABLE public.appointment_blocks FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.appointment_blocks TO anon, authenticated, service_role;

REVOKE ALL ON TABLE public.appointments FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.appointments TO anon, authenticated, service_role;

REVOKE ALL ON TABLE public.categories FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.categories TO anon, authenticated, service_role;

REVOKE ALL ON TABLE public.order_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.order_items TO anon, authenticated;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.order_items TO service_role;

REVOKE ALL ON TABLE public.orders FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.orders TO anon, authenticated;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.orders TO service_role;

REVOKE ALL ON TABLE public.products FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.products TO anon, authenticated, service_role;

REVOKE ALL ON TABLE public.professionals FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.professionals TO anon, authenticated, service_role;

REVOKE ALL ON TABLE public.promotions FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.promotions TO anon, authenticated, service_role;

REVOKE ALL ON TABLE public.store_users FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.store_users TO anon, authenticated;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.store_users TO service_role;

REVOKE ALL ON TABLE public.stores FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.stores TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_appointment_atomic(uuid, uuid, uuid, character varying, uuid, character varying, character varying, character varying, character varying, date, character varying, integer, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_appointment_atomic(uuid, uuid, uuid, character varying, uuid, character varying, character varying, character varying, character varying, date, character varying, integer, text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_public_occupied_intervals(uuid, uuid, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_occupied_intervals(uuid, uuid, date) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_user_tenant_ids() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_user_tenant_ids() TO PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_superadmin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_superadmin() TO PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_tenant_admin(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_tenant_admin(uuid) TO PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.require_authorized_store_plan_write() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.require_authorized_store_plan_write() TO service_role;

REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO PUBLIC, anon, authenticated, service_role;

-- Objeto de plataforma. Si ya existe, su definición se respeta.
DO $platform$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NULL THEN
    EXECUTE $ddl$
CREATE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
$ddl$;
    REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO PUBLIC, anon, authenticated, service_role;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_event_trigger WHERE evtname = 'ensure_rls') THEN
    CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
      WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      EXECUTE FUNCTION public.rls_auto_enable();
  END IF;
END
$platform$;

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

-- Migración consolidada restrict_function_access
-- Maxinego: conservar los OID de los auxiliares usados en políticas de RLS y Storage.
SET LOCAL lock_timeout = '4s';
CREATE SCHEMA maxinego_internal AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA maxinego_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA maxinego_internal TO anon, authenticated, service_role;

ALTER FUNCTION public.update_updated_at_column() SET search_path = pg_catalog;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- Ambas operaciones se invocan desde el servidor, que valida el horario y la tienda.
REVOKE EXECUTE ON FUNCTION public.create_appointment_atomic(uuid,uuid,uuid,character varying,uuid,character varying,character varying,character varying,character varying,date,character varying,integer,text),
  public.get_public_occupied_intervals(uuid,uuid,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_appointment_atomic(uuid,uuid,uuid,character varying,uuid,character varying,character varying,character varying,character varying,date,character varying,integer,text),
  public.get_public_occupied_intervals(uuid,uuid,date) TO service_role;

ALTER FUNCTION public.get_user_tenant_ids() SET SCHEMA maxinego_internal;
ALTER FUNCTION public.is_superadmin() SET SCHEMA maxinego_internal;
ALTER FUNCTION public.is_tenant_admin(uuid) SET SCHEMA maxinego_internal;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA maxinego_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA maxinego_internal TO authenticated, service_role;
-- La política receipts_upload necesita evaluar esta función también sin sesión.
GRANT EXECUTE ON FUNCTION maxinego_internal.get_user_tenant_ids() TO anon;

-- Las referencias textuales de PL/pgSQL requieren el nuevo nombre cualificado.
DO $helpers$
DECLARE
  fn regprocedure;
  definition text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['maxinego_internal.is_tenant_admin(uuid)'::regprocedure,
                            'maxinego_internal.get_user_tenant_ids()'::regprocedure] LOOP
    definition := pg_get_functiondef(fn);
    IF position('FROM store_users su' IN definition) = 0 THEN
      RAISE EXCEPTION 'Definición inesperada en %', fn;
    END IF;
    definition := replace(definition, 'FROM store_users su', 'FROM public.store_users su');
    definition := replace(definition, 'is_superadmin()', 'maxinego_internal.is_superadmin()');
    EXECUTE definition;
  END LOOP;
  definition := pg_get_functiondef('public.store_analytics(uuid)'::regprocedure);
  IF position('public.is_superadmin()' IN definition) = 0 OR
     position('public.get_user_tenant_ids()' IN definition) = 0 THEN
    RAISE EXCEPTION 'Definición inesperada de estadísticas';
  END IF;
  definition := replace(definition, 'public.is_superadmin()', 'maxinego_internal.is_superadmin()');
  EXECUTE replace(definition, 'public.get_user_tenant_ids()', 'maxinego_internal.get_user_tenant_ids()');
END
$helpers$;
ALTER FUNCTION maxinego_internal.get_user_tenant_ids() SET search_path = pg_catalog;
ALTER FUNCTION maxinego_internal.is_tenant_admin(uuid) SET search_path = pg_catalog;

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
  PERFORM pg_advisory_xact_lock(hashtext(NEW.professional_id::text)::bigint);

  IF TG_TABLE_NAME = 'appointment_blocks' THEN
    IF NEW.start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='INVALID_BLOCK_TIME';
    END IF;
    IF EXISTS (
      SELECT FROM public.appointment_blocks b
      WHERE b.professional_id=NEW.professional_id AND b.id<>NEW.id
        AND b.date+b.start_time::time < ends_at
        AND b.date+b.start_time::time+make_interval(mins=>b.duration_minutes)>starts_at
    ) THEN
      RAISE EXCEPTION USING ERRCODE='23P01', MESSAGE='OVERLAP_CONFLICT_BLOCK';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.tenant_id = NEW.tenant_id AND a.professional_id = NEW.professional_id
        AND a.status IN ('pending','confirmed')
        AND a.date + a.start_time::time < ends_at
        AND a.date + a.start_time::time + make_interval(mins => a.duration_minutes) > starts_at
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'OVERLAP_CONFLICT_APPOINTMENT';
    END IF;
  ELSIF EXISTS (
    SELECT 1 FROM public.appointment_blocks b
    WHERE b.tenant_id = NEW.tenant_id AND b.professional_id = NEW.professional_id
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

-- Valida altas y reactivaciones en la misma transacción de la cita.
SET LOCAL lock_timeout = '4s';

CREATE FUNCTION maxinego_internal.guard_appointment_service()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog
AS $guard$
DECLARE
  hours jsonb;
  minutes_text text;
  expected_minutes int := 60;
BEGIN
  -- Un cambio de estado normal conserva las citas históricas, incluso tras una pausa.
  IF TG_OP='UPDATE' AND OLD.status IN ('pending','confirmed')
     AND (OLD.service_id,OLD.tenant_id,OLD.professional_id,OLD.date,OLD.start_time,OLD.duration_minutes)
       IS NOT DISTINCT FROM
         (NEW.service_id,NEW.tenant_id,NEW.professional_id,NEW.date,NEW.start_time,NEW.duration_minutes) THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.stores s WHERE s.id=NEW.tenant_id AND s.status IN ('activo','prueba') FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='APPOINTMENT_SERVICE_UNAVAILABLE';
  END IF;

  -- Bloquear en el mismo orden que save_service_assignments.
  SELECT p.attributes->>'duration_minutes' INTO minutes_text
  FROM public.products p
  WHERE p.id = NEW.service_id AND p.tenant_id = NEW.tenant_id
    AND p.status = 'activo' AND p.is_available IS TRUE
    AND (p.attributes -> 'is_service') IS DISTINCT FROM 'false'::jsonb
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='APPOINTMENT_SERVICE_UNAVAILABLE';
  END IF;
  IF minutes_text ~ '^[0-9]{1,4}$' THEN
    expected_minutes := coalesce(nullif(minutes_text::int,0),60);
  END IF;

  SELECT f.schedule INTO hours FROM public.professionals f
    WHERE f.id=NEW.professional_id AND f.tenant_id=NEW.tenant_id
      AND f.is_active AND NEW.service_id=ANY(f.service_ids)
    FOR SHARE;
  IF NOT FOUND OR NEW.duration_minutes <> expected_minutes OR
     NEW.start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR NOT EXISTS (
    SELECT FROM jsonb_array_elements(hours) d
    WHERE d->'dayOfWeek'=to_jsonb(extract(dow FROM NEW.date)::int) AND d->'isOpen'='true'::jsonb
      AND d->>'startTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      AND d->>'endTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      AND NEW.start_time >= (d->>'startTime')
      AND NEW.date + NEW.start_time::time + make_interval(mins => NEW.duration_minutes)
          <= NEW.date + (d->>'endTime')::time
  ) THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='APPOINTMENT_SCHEDULE_CHANGED';
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION maxinego_internal.guard_appointment_service()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_guard_appointment_service
AFTER INSERT OR UPDATE OF tenant_id, service_id, professional_id, date, start_time, duration_minutes, status
ON public.appointments FOR EACH ROW
WHEN (NEW.status IN ('pending', 'confirmed'))
EXECUTE FUNCTION maxinego_internal.guard_appointment_service();

CREATE OR REPLACE FUNCTION maxinego_internal.guard_professional_schedule()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
BEGIN
  IF NEW.schedule='[]'::jsonb THEN RETURN NEW; END IF;
  IF jsonb_typeof(NEW.schedule) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='INVALID_PROFESSIONAL_SCHEDULE';
  END IF;
  IF jsonb_array_length(NEW.schedule) <> 7 OR
     (SELECT count(DISTINCT d->>'dayOfWeek') FROM jsonb_array_elements(NEW.schedule) d) <> 7 OR
     EXISTS (SELECT FROM jsonb_array_elements(NEW.schedule) d WHERE
       jsonb_typeof(d->'dayOfWeek') IS DISTINCT FROM 'number' OR d->>'dayOfWeek' !~ '^[0-6]$'
       OR jsonb_typeof(d->'isOpen') IS DISTINCT FROM 'boolean'
       OR (d->'isOpen'='true'::jsonb AND (
         coalesce(d->>'startTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         OR coalesce(d->>'endTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         OR (d->>'startTime') >= (d->>'endTime')))) THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='INVALID_PROFESSIONAL_SCHEDULE';
  END IF;
  RETURN NEW;
END
$guard$;
REVOKE ALL ON FUNCTION maxinego_internal.guard_professional_schedule() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_professional_schedule BEFORE INSERT OR UPDATE OF schedule ON public.professionals
  FOR EACH ROW EXECUTE FUNCTION maxinego_internal.guard_professional_schedule();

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
  period_started_on date,
  bank_confirmed boolean NOT NULL DEFAULT false,
  rejection_reason text,
  renewal_on date GENERATED ALWAYS AS (
    CASE WHEN status = 'verified' THEN
      (COALESCE(period_started_on, paid_on) + CASE cycle
        WHEN 'mensual' THEN interval '1 month'
        WHEN 'semestral' THEN interval '6 months'
        WHEN 'anual' THEN interval '12 months'
      END)::date
    END
  ) STORED,
  CONSTRAINT subscription_period_start_valid CHECK (
    period_started_on IS NULL OR (status = 'verified' AND isfinite(period_started_on))
  ),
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
REVOKE ALL ON FUNCTION maxinego_internal.record_subscription_payment() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_subscription_payment BEFORE INSERT OR UPDATE ON public.subscription_payments
FOR EACH ROW EXECUTE FUNCTION maxinego_internal.record_subscription_payment();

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
REVOKE ALL ON FUNCTION public.buyer_history(text,uuid,timestamptz,uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_history(text,uuid,timestamptz,uuid) TO authenticated;

-- No modifica productos ni archivos. La API de Storage conserva la última decisión
-- aunque la página sea antigua o aparezca otra referencia entre la consulta y el borrado.
CREATE FUNCTION maxinego_internal.product_image_state(p_path text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $image$
DECLARE
  file_name text := split_part(p_path, '/', 2);
BEGIN
  IF auth.uid() IS NULL OR p_path IS NULL OR length(p_path) > 160
     OR p_path !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}(_slot[12])?(_[a-f0-9-]{36})?[.](png|jpg|jpeg|webp)$'
     OR NOT (maxinego_internal.is_superadmin() OR EXISTS (
       SELECT 1 FROM maxinego_internal.get_user_tenant_ids() t
       WHERE t.tenant_id::text = split_part(p_path, '/', 1)
     )) THEN
    RETURN 'denied';
  END IF;

  -- Buscar el nombre completo también en galerías heredadas, otras tiendas y
  -- comprobantes. La persona que consulta no recibe datos de esos registros.
  IF EXISTS (SELECT 1 FROM public.products p
             WHERE strpos(p.image_url, file_name) > 0 OR strpos(p.attributes::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.order_items i WHERE strpos(i.item_details::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.orders o WHERE strpos(o.checkout_details::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.stores s WHERE strpos(to_jsonb(s)::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.professionals r WHERE strpos(r.avatar_url, file_name) > 0) THEN
    RETURN 'referenced';
  END IF;
  RETURN 'unused';
END
$image$;
REVOKE ALL ON FUNCTION maxinego_internal.product_image_state(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.product_image_state(text) TO authenticated;

CREATE FUNCTION public.product_image_cleanup_state(p_path text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $state$
DECLARE
  state text := maxinego_internal.product_image_state(p_path);
BEGIN
  IF state = 'unused' AND NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'product-images' AND o.name = p_path
  ) THEN RETURN 'missing'; END IF;
  RETURN state;
END
$state$;
REVOKE ALL ON FUNCTION public.product_image_cleanup_state(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.product_image_cleanup_state(text) TO authenticated;

-- Se mantiene la política de pertenencia a la tienda. Esta condición adicional
-- no otorga acceso y solo afecta a la eliminación de imágenes de productos.
CREATE POLICY product_images_protect_references ON storage.objects
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'product-images' OR maxinego_internal.product_image_state(name) = 'unused');

-- Guarda la ficha completa y solo los cambios de asignación confirmados en el editor.
-- La agenda sigue siendo la fuente de las asignaciones. No se recalculan datos previos.
CREATE FUNCTION public.save_service_assignments(
  p_product jsonb, p_expected_updated_at timestamptz, p_changes jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $service$
DECLARE
  item public.products;
  saved public.products;
  change record;
BEGIN
  item := jsonb_populate_record(NULL::public.products, p_product);
  IF item.id IS NULL OR item.tenant_id IS NULL
     OR NOT maxinego_internal.is_tenant_admin(item.tenant_id)
     OR NOT EXISTS (SELECT 1 FROM public.stores WHERE id = item.tenant_id AND store_type = 'servicios')
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SERVICE_ACCESS_DENIED';
  END IF;
  IF item.attributes->'is_service' IS DISTINCT FROM 'true'::jsonb
     OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_changes) = 0
     OR (item.category_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.categories WHERE tenant_id = item.tenant_id AND id = item.category_id
     ))
  THEN
    RAISE EXCEPTION 'INVALID_SERVICE';
  END IF;

  IF p_expected_updated_at IS NULL THEN
    INSERT INTO public.products (id, tenant_id, category_id, name, description, price,
                                  is_available, image_url, status, attributes)
      VALUES (item.id, item.tenant_id, item.category_id, item.name, item.description,
              item.price, item.is_available, item.image_url, item.status, item.attributes)
      RETURNING * INTO saved;
  ELSE
    UPDATE public.products SET category_id = item.category_id, name = item.name,
      description = item.description, price = item.price, is_available = item.is_available,
      image_url = item.image_url, status = item.status, attributes = item.attributes
    WHERE id = item.id AND tenant_id = item.tenant_id AND updated_at = p_expected_updated_at
    RETURNING * INTO saved;
    IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_CHANGED'; END IF;
  END IF;

  -- Actualizar en orden estable y sin sustituir el resto de la lista. La versión
  -- evita pisar cambios de otro dispositivo. Cualquier conflicto revierte la ficha.
  FOR change IN
    SELECT * FROM jsonb_to_recordset(p_changes)
      AS c(id uuid, updated_at timestamptz, assigned boolean) ORDER BY c.id
  LOOP
    UPDATE public.professionals AS f
    SET service_ids = CASE WHEN change.assigned THEN array_append(f.service_ids, item.id)
                           ELSE array_remove(f.service_ids, item.id) END
    WHERE f.tenant_id = item.tenant_id AND f.id = change.id
      AND f.updated_at = change.updated_at AND (f.is_active OR NOT change.assigned)
      AND (item.id = ANY(f.service_ids)) <> change.assigned;
    IF NOT FOUND THEN RAISE EXCEPTION 'ASSIGNMENT_CHANGED'; END IF;
  END LOOP;
  RETURN to_jsonb(saved);
END
$service$;

REVOKE ALL ON FUNCTION public.save_service_assignments(jsonb, timestamptz, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_service_assignments(jsonb, timestamptz, jsonb) TO authenticated;

-- Los buckets se gestionan por la API de Storage. Ver 04_validation_tests.sql.
ROLLBACK;
