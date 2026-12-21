-- Agenda: proteger historia, disponibilidad y asignaciones sin reescribir filas.

SET LOCAL lock_timeout = '4s';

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

CREATE OR REPLACE FUNCTION public.get_public_occupied_intervals(p_tenant_id uuid, p_professional_id uuid, p_date date)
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

CREATE OR REPLACE FUNCTION maxinego_internal.guard_appointment_block_overlap()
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

CREATE OR REPLACE FUNCTION maxinego_internal.guard_appointment_service()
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

DROP TRIGGER trg_guard_appointment_service ON public.appointments;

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

ALTER TABLE public.appointments DROP CONSTRAINT appointments_professional_id_fkey,
  ADD CONSTRAINT appointments_professional_id_fkey FOREIGN KEY (professional_id) REFERENCES public.professionals(id) ON DELETE RESTRICT;

ALTER TABLE public.appointment_blocks DROP CONSTRAINT appointment_blocks_professional_id_fkey,
  ADD CONSTRAINT appointment_blocks_professional_id_fkey FOREIGN KEY (professional_id) REFERENCES public.professionals(id) ON DELETE RESTRICT;
