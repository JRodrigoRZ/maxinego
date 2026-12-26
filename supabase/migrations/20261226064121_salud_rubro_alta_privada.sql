-- Salud: sexto rubro con alta administrativa privada. No publicar, no admitir pacientes
-- reales ni modificar el piloto clínico. No crea ningún comercio ni cuenta.
SET LOCAL lock_timeout='4s';

CREATE OR REPLACE FUNCTION maxinego_internal.guard_salud_store_type_pilot()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF OLD.store_type IS DISTINCT FROM NEW.store_type AND
      (OLD.store_type::text='salud' OR NEW.store_type::text='salud') THEN
      RAISE EXCEPTION 'El rubro Salud se define al crear el comercio; no se permite conversión' USING ERRCODE='42501';
   END IF;
 ELSE
   IF NEW.store_type::text='salud' AND
      (CURRENT_USER <> 'service_role' OR NEW.status::text IS DISTINCT FROM 'inactivo'
       OR NEW.plan_id NOT IN ('basic','pro') OR NEW.plan_id IS NULL) THEN
      RAISE EXCEPTION 'Salud requiere alta administrativa privada Basic o Pro' USING ERRCODE='42501';
   END IF;
 END IF;
 IF NEW.store_type::text='salud' AND NEW.status::text NOT IN ('inactivo','suspendido') THEN
   RAISE EXCEPTION 'Salud permanece en preparación privada; publicación no habilitada' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.guard_salud_store_type_pilot() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER stores_guard_salud_type_pilot ON public.stores;
CREATE TRIGGER stores_guard_salud_type_pilot BEFORE INSERT OR UPDATE OF store_type,status,plan_id ON public.stores
FOR EACH ROW EXECUTE FUNCTION maxinego_internal.guard_salud_store_type_pilot();

-- Ninguna cita comercial para los nuevos rubros Salud, incluso una escritura privilegiada.
-- El piloto usa tablas privadas distintas y conserva intactos sus permisos.
CREATE FUNCTION maxinego_internal.guard_salud_commercial_appointment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF EXISTS (SELECT 1 FROM public.stores s WHERE s.id=NEW.tenant_id AND s.store_type::text='salud') THEN
   RAISE EXCEPTION 'Citas reales Salud no habilitadas' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION maxinego_internal.guard_salud_commercial_appointment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_salud_commercial_appointment BEFORE INSERT OR UPDATE ON public.appointments
FOR EACH ROW EXECUTE FUNCTION maxinego_internal.guard_salud_commercial_appointment();

-- Permite la configuración privada de consultas y profesionales, sin citas ni PII nueva.
-- Guarda la ficha completa y solo los cambios de asignación confirmados en el editor.
-- La agenda sigue siendo la fuente de las asignaciones. No se recalculan datos previos.
CREATE OR REPLACE FUNCTION public.save_service_assignments(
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
     OR NOT EXISTS (SELECT 1 FROM public.stores WHERE id = item.tenant_id AND (store_type = 'servicios' OR (store_type = 'salud' AND status = 'inactivo')))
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
