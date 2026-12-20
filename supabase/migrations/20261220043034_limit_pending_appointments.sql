-- Límite para las altas públicas. Se mantienen la firma, los permisos y las citas existentes.
CREATE OR REPLACE FUNCTION public.create_appointment_atomic(p_id uuid, p_tenant_id uuid, p_service_id uuid, p_service_name character varying, p_professional_id uuid, p_professional_name character varying, p_customer_name character varying, p_customer_phone character varying, p_customer_email character varying, p_date date, p_start_time character varying, p_duration_minutes integer, p_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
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
