-- Refuerzo comercial de stores.appearance. Sin UPDATE de filas existentes.
-- No cambia RLS, el plan contratado, los diseños activos ni el acceso de Agente Max.
-- El trigger existente de cambio de plan sigue siendo independiente.
SET LOCAL lock_timeout = '3s';

CREATE FUNCTION maxinego_internal.guard_store_appearance_plan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $guard$
DECLARE
  current_plan text;
  previous_appearance jsonb;
  next_appearance jsonb;
  field text;
  -- Los mismos campos exclusivos que conserva saveStoreAppearance al bajar de plan.
  pro_fields constant text[] := ARRAY[
    'brandPrimaryColor', 'brandSecondaryColor', 'brandAccentColor',
    'customDomain', 'domainVerified', 'stories', 'g7Settings'
  ];
  paid_fields constant text[] := ARRAY[
    'banners', 'templateId', 'visualStyle', 'highlightsLayout', 'highlights'
  ];
  -- Modelos tier=basic del catálogo actual, más el modelo estándar.
  basic_templates constant text[] := ARRAY[
    'free','g1','g2','m2','m4','s1','s4','b2','b3','c1','c3'
  ];
BEGIN
  -- Solo el servicio del servidor (no un claim o metadato editable) puede
  -- preparar/modificar configuraciones contratadas administrativamente.
  IF CURRENT_USER = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- Se usa el plan persistido ANTERIOR, no un plan enviado junto al PATCH.
  current_plan := COALESCE(OLD.plan_id::text, 'basic');
  IF current_plan NOT IN ('free', 'basic', 'pro') THEN
    RAISE EXCEPTION 'No se pudo verificar el plan de apariencia del comercio.'
      USING ERRCODE = '42501';
  END IF;

  previous_appearance := COALESCE(OLD.appearance, '{}'::jsonb);
  next_appearance := NEW.appearance;
  IF next_appearance IS NULL OR jsonb_typeof(next_appearance) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'La configuración de apariencia debe ser un objeto.'
      USING ERRCODE = '22023';
  END IF;

  IF current_plan <> 'pro' THEN
    FOREACH field IN ARRAY pro_fields LOOP
      -- No borrar ni reescribir ajustes premium heredados cuando el comercio
      -- cambia un campo permitido. También se rechaza reemplazar por null.
      IF (previous_appearance -> field) IS DISTINCT FROM (next_appearance -> field) THEN
        RAISE EXCEPTION 'Este ajuste de apariencia requiere Plan Pro.'
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;

  IF current_plan = 'free' THEN
    FOREACH field IN ARRAY paid_fields LOOP
      IF (previous_appearance -> field) IS DISTINCT FROM (next_appearance -> field) THEN
        RAISE EXCEPTION 'Este ajuste de apariencia requiere Plan Basic o Pro.'
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  ELSIF current_plan = 'basic' AND
    (previous_appearance -> 'templateId') IS DISTINCT FROM (next_appearance -> 'templateId') THEN
    IF jsonb_typeof(next_appearance -> 'templateId') IS DISTINCT FROM 'string'
       OR NOT COALESCE(next_appearance ->> 'templateId' = ANY(basic_templates), false) THEN
      RAISE EXCEPTION 'El modelo de apariencia no está disponible en Plan Basic.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION maxinego_internal.guard_store_appearance_plan()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER stores_guard_appearance_plan
BEFORE UPDATE OF appearance ON public.stores
FOR EACH ROW
WHEN (OLD.appearance IS DISTINCT FROM NEW.appearance)
EXECUTE FUNCTION maxinego_internal.guard_store_appearance_plan();
