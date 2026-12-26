-- Salud: agenda administrativa real opt-in, sin expedientes ni notas clínicas.
-- No activa ningún centro, no cambia otros rubros y mantiene las tablas clínicas aisladas.
SET LOCAL lock_timeout='4s';

CREATE TABLE maxinego_internal.salud_agenda_release (
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 changed_by uuid NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE maxinego_internal.salud_agenda_release ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE maxinego_internal.salud_agenda_release FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.appointments ADD COLUMN health_consent_version text CHECK(health_consent_version IS NULL OR health_consent_version='SALUD-AGENDA-1');

CREATE FUNCTION maxinego_internal.salud_agenda_state(t uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT coalesce((SELECT CASE WHEN s.store_type::text<>'salud' THEN 'other'
 WHEN coalesce(r.enabled,false) AND s.status::text='activo' THEN 'enabled_active'
 WHEN coalesce(r.enabled,false) THEN 'enabled_private' ELSE 'private' END
 FROM public.stores s LEFT JOIN maxinego_internal.salud_agenda_release r ON r.tenant_id=s.id WHERE s.id=t),'other')
$f$;
REVOKE ALL ON FUNCTION maxinego_internal.salud_agenda_state(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.salud_agenda_state(uuid) TO authenticated,service_role;

CREATE FUNCTION maxinego_internal.salud_agenda_member(t uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.store_users m WHERE m.tenant_id=t AND m.user_id=auth.uid() AND m.is_active AND m.role::text='admin')
$f$;
REVOKE ALL ON FUNCTION maxinego_internal.salud_agenda_member(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.salud_agenda_member(uuid) TO authenticated;

-- No se usa el permiso global SuperAdmin para consultar datos de citas de Salud.
CREATE POLICY salud_appointment_select_guard ON public.appointments AS RESTRICTIVE FOR SELECT TO authenticated
 USING (maxinego_internal.salud_agenda_state(tenant_id)='other' OR maxinego_internal.salud_agenda_member(tenant_id));
CREATE POLICY salud_appointment_update_guard ON public.appointments AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (maxinego_internal.salud_agenda_state(tenant_id)='other' OR maxinego_internal.salud_agenda_member(tenant_id))
 WITH CHECK(maxinego_internal.salud_agenda_state(tenant_id)='other' OR maxinego_internal.salud_agenda_member(tenant_id));
CREATE POLICY salud_appointment_insert_guard ON public.appointments AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(maxinego_internal.salud_agenda_state(tenant_id)='other');
CREATE POLICY salud_appointment_delete_guard ON public.appointments AS RESTRICTIVE FOR DELETE TO authenticated
 USING(maxinego_internal.salud_agenda_state(tenant_id)='other');

CREATE OR REPLACE FUNCTION maxinego_internal.guard_salud_store_type_pilot()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF OLD.store_type IS DISTINCT FROM NEW.store_type AND (OLD.store_type::text='salud' OR NEW.store_type::text='salud') THEN
      RAISE EXCEPTION 'No se permite conversión de rubro Salud' USING ERRCODE='42501';
   END IF;
 ELSE
   IF NEW.store_type::text='salud' AND (CURRENT_USER<>'service_role' OR NEW.status::text IS DISTINCT FROM 'inactivo' OR NEW.plan_id NOT IN ('basic','pro') OR NEW.plan_id IS NULL) THEN
      RAISE EXCEPTION 'Salud requiere alta administrativa privada Basic o Pro' USING ERRCODE='42501';
   END IF;
 END IF;
 IF NEW.store_type::text='salud' AND NEW.status::text NOT IN ('inactivo','suspendido') AND
    (NEW.status::text<>'activo' OR maxinego_internal.salud_agenda_state(NEW.id) NOT IN('enabled_private','enabled_active')) THEN
   RAISE EXCEPTION 'Agenda real de Salud no autorizada' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$fn$;

-- La habilitación es específica del centro. No publica un comercio ni inicia cobros.
CREATE FUNCTION maxinego_internal.salud_agenda_control(t uuid, op text, desired boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE actor uuid:=auth.uid();s public.stores%rowtype;allowed boolean;
BEGIN
 IF actor IS NULL OR (maxinego_internal.is_superadmin() IS NOT TRUE AND maxinego_internal.salud_agenda_member(t) IS NOT TRUE) THEN RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.stores WHERE id=t FOR UPDATE;
 IF NOT FOUND OR s.store_type::text<>'salud' THEN RAISE EXCEPTION 'Rubro no válido' USING ERRCODE='42501'; END IF;
 IF op='read' THEN
   RETURN jsonb_build_object('enabled',coalesce((SELECT r.enabled FROM maxinego_internal.salud_agenda_release r WHERE r.tenant_id=t),false));
 END IF;
 IF op<>'set' OR desired IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Solo SuperAdmin puede habilitar la agenda' USING ERRCODE='42501'; END IF;
 IF s.status::text NOT IN('inactivo','suspendido') THEN RAISE EXCEPTION 'Desactivá el comercio antes de cambiar la autorización' USING ERRCODE='22023'; END IF;
 -- El centro creado para la validación permanece siempre privado y sin pacientes.
 IF desired AND (s.id='89a85262-e878-4367-b9c3-a77002301627'::uuid OR s.slug='centro-salud-demo-no-contactar' OR s.plan_id NOT IN ('basic','pro')) THEN RAISE EXCEPTION 'Centro ficticio o plan no elegible' USING ERRCODE='42501'; END IF;
 IF desired AND length(regexp_replace(coalesce(nullif(btrim(s.profile->>'whatsapp'),''),s.profile->>'phone',''),'[^0-9]','','g')) NOT BETWEEN 7 AND 15 THEN RAISE EXCEPTION 'Configurá el WhatsApp o teléfono oficial del centro' USING ERRCODE='22023'; END IF;
 IF desired AND NOT EXISTS(SELECT 1 FROM public.products p JOIN public.professionals f ON f.tenant_id=p.tenant_id AND p.id=ANY(f.service_ids) AND f.is_active
   WHERE p.tenant_id=t AND p.status::text='activo' AND p.is_available AND p.attributes->'is_service'='true'::jsonb AND EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.schedule)='array' THEN f.schedule ELSE '[]'::jsonb END) d WHERE d->'isOpen'='true'::jsonb AND d->>'startTime' < d->>'endTime')) THEN
    RAISE EXCEPTION 'Configurá una consulta activa y un profesional asignado' USING ERRCODE='22023';
 END IF;
 INSERT INTO maxinego_internal.salud_agenda_release(tenant_id,enabled,changed_by) VALUES(t,desired,actor)
 ON CONFLICT(tenant_id) DO UPDATE SET enabled=excluded.enabled,changed_by=actor,changed_at=now();
 RETURN jsonb_build_object('enabled',desired);
END;
$f$;
REVOKE ALL ON FUNCTION maxinego_internal.salud_agenda_control(uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.salud_agenda_control(uuid,text,boolean) TO authenticated;
CREATE FUNCTION public.salud_agenda_control(p_tenant uuid,p_action text,p_enabled boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.salud_agenda_control(p_tenant,p_action,p_enabled) $$;
REVOKE ALL ON FUNCTION public.salud_agenda_control(uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.salud_agenda_control(uuid,text,boolean) TO authenticated;

-- Solo el RPC de Salud aceptará una solicitud sin cuenta, correo, notas ni datos clínicos.
CREATE OR REPLACE FUNCTION maxinego_internal.guard_salud_commercial_appointment()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $f$
DECLARE st text:=maxinego_internal.salud_agenda_state(NEW.tenant_id);
BEGIN
 IF TG_OP='UPDATE' AND maxinego_internal.salud_agenda_state(OLD.tenant_id)<>'other' AND OLD.tenant_id IS DISTINCT FROM NEW.tenant_id THEN
   RAISE EXCEPTION 'Cita Salud intransferible' USING ERRCODE='42501';
 END IF;
 IF st='other' THEN
   IF NEW.health_consent_version IS NOT NULL THEN RAISE EXCEPTION 'Consentimiento Salud reservado al rubro' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.customer_id IS NOT NULL OR NEW.customer_email IS DISTINCT FROM '' OR NEW.notes IS DISTINCT FROM '' THEN
   RAISE EXCEPTION 'Salud agenda no admite cuenta, correo ni notas' USING ERRCODE='42501';
 END IF;
 IF TG_OP='INSERT' THEN
   IF st<>'enabled_active' OR CURRENT_USER<>'service_role' OR current_setting('maxinego.salud_agenda_consent',true) IS DISTINCT FROM 'SALUD-AGENDA-1'
      OR NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=NEW.service_id AND p.tenant_id=NEW.tenant_id AND p.attributes->'is_service'='true'::jsonb)
      OR NEW.status<>'pending' OR length(btrim(NEW.customer_name)) NOT BETWEEN 1 AND 100 OR length(NEW.customer_phone) NOT BETWEEN 7 AND 25 THEN
       RAISE EXCEPTION 'Agenda Salud no autorizada o falta consentimiento' USING ERRCODE='42501';
   END IF;
   NEW.health_consent_version:='SALUD-AGENDA-1';
 ELSE
   IF (OLD.id,OLD.created_at,OLD.tenant_id,OLD.service_id,OLD.service_name,OLD.professional_id,OLD.professional_name,OLD.customer_name,OLD.customer_phone,OLD.customer_email,OLD.customer_id,OLD.date,OLD.start_time,OLD.duration_minutes,OLD.notes,OLD.health_consent_version)
       IS DISTINCT FROM
      (NEW.id,NEW.created_at,NEW.tenant_id,NEW.service_id,NEW.service_name,NEW.professional_id,NEW.professional_name,NEW.customer_name,NEW.customer_phone,NEW.customer_email,NEW.customer_id,NEW.date,NEW.start_time,NEW.duration_minutes,NEW.notes,NEW.health_consent_version) THEN
     RAISE EXCEPTION 'La solicitud Salud no se modifica; confirmar o rechazar' USING ERRCODE='42501';
   END IF;
   IF OLD.status IS DISTINCT FROM NEW.status AND (OLD.status<>'pending' OR NEW.status NOT IN ('confirmed','rejected')) THEN
     RAISE EXCEPTION 'Transición Salud inválida' USING ERRCODE='22023';
   END IF;
 END IF;
 RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION maxinego_internal.guard_salud_commercial_appointment() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.create_salud_agenda_appointment(p_id uuid,p_tenant_id uuid,p_service_id uuid,p_service_name varchar,p_professional_id uuid,p_professional_name varchar,p_customer_name varchar,p_customer_phone varchar,p_date date,p_start_time varchar,p_duration_minutes integer,p_consent_version text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $f$
DECLARE result jsonb;
BEGIN
 IF CURRENT_USER<>'service_role' OR p_consent_version IS DISTINCT FROM 'SALUD-AGENDA-1' OR maxinego_internal.salud_agenda_state(p_tenant_id)<>'enabled_active' THEN
   RAISE EXCEPTION 'Agenda no habilitada o consentimiento faltante' USING ERRCODE='42501';
 END IF;
 PERFORM set_config('maxinego.salud_agenda_consent','SALUD-AGENDA-1',true);
 result:=public.create_buyer_appointment(NULL::uuid,p_id,p_tenant_id,p_service_id,p_service_name,p_professional_id,p_professional_name,p_customer_name,p_customer_phone,''::varchar,p_date,p_start_time,p_duration_minutes,''::text);
 PERFORM set_config('maxinego.salud_agenda_consent','',true);
 RETURN result;
END;
$f$;
REVOKE ALL ON FUNCTION public.create_salud_agenda_appointment(uuid,uuid,uuid,varchar,uuid,varchar,varchar,varchar,date,varchar,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_salud_agenda_appointment(uuid,uuid,uuid,varchar,uuid,varchar,varchar,varchar,date,varchar,integer,text) TO service_role;

-- Permitir editar asignaciones activas de Salud, sin incorporar pacientes.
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
     OR NOT EXISTS (SELECT 1 FROM public.stores WHERE id = item.tenant_id AND (store_type = 'servicios' OR (store_type = 'salud' AND status IN ('inactivo','activo'))))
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

-- Los módulos transversales no tienen acceso a las citas Salud en esta etapa.
CREATE OR REPLACE FUNCTION maxinego_internal.module_enabled(p_tenant uuid,p_module text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce(auth.uid() IS NOT NULL AND maxinego_internal.is_tenant_admin(p_tenant) IS TRUE
  AND p_module IN ('clientes','fideliza','referidos','billar')
  AND EXISTS(SELECT 1 FROM public.stores s WHERE s.id=p_tenant AND s.store_type::text<>'salud' AND
   (s.id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR
    (s.status::text IN ('activo','prueba') AND s.plan_id::text IN ('basic','pro') AND
     ((p_module='billar' AND s.store_type::text='billar') OR
      ((p_module<>'billar' OR s.store_type::text IN ('servicios','general')) AND
       EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements e WHERE e.tenant_id=s.id AND e.module=p_module AND e.enabled)))
     AND (p_module<>'fideliza' OR EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements e WHERE e.tenant_id=s.id AND e.module='clientes' AND e.enabled))
    )
   )),false)
$fn$;
CREATE OR REPLACE FUNCTION maxinego_internal.set_store_module(p_tenant uuid,p_module text,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE v_store public.stores%ROWTYPE; actor uuid:=auth.uid(); prev boolean;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Solo SuperAdmin puede habilitar módulos' USING ERRCODE='42501'; END IF;
 IF p_module IS NULL OR p_module NOT IN ('clientes','fideliza','referidos','billar') OR p_enabled IS NULL THEN RAISE EXCEPTION 'Módulo inválido' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_store FROM public.stores WHERE id=p_tenant FOR UPDATE;
 IF v_store.id IS NULL OR p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid THEN RAISE EXCEPTION 'El Laboratorio conserva sus módulos de prueba' USING ERRCODE='22023'; END IF;
 IF p_enabled AND v_store.store_type::text='salud' THEN RAISE EXCEPTION 'Módulos transversales Salud no habilitados en agenda mínima' USING ERRCODE='42501'; END IF;
 IF p_enabled AND (v_store.status::text NOT IN ('activo','prueba') OR v_store.plan_id::text NOT IN ('basic','pro')) THEN RAISE EXCEPTION 'El comercio debe estar activo o en prueba con plan Basic o Pro' USING ERRCODE='22023'; END IF;
 IF p_module='billar' AND v_store.store_type::text='billar' THEN
   RAISE EXCEPTION 'Billar está incluido en el rubro; activá el comercio con Basic o Pro' USING ERRCODE='22023';
 END IF;
 IF p_module='billar' AND p_enabled AND NOT EXISTS (
   SELECT 1 FROM maxinego_internal.store_module_entitlements e
   WHERE e.tenant_id=p_tenant AND e.module='billar' AND e.enabled
 ) THEN RAISE EXCEPTION 'Las nuevas altas de Billar requieren el rubro Billar' USING ERRCODE='22023'; END IF;
 -- Fila de comercio serializa cambios de configuración; se bloquean filas
 -- de permisos en orden fijo para que ningún RPC inicie trabajo durante la baja.
 INSERT INTO maxinego_internal.store_module_entitlements(tenant_id,module,enabled,updated_by)
 VALUES(p_tenant,p_module,false,actor) ON CONFLICT(tenant_id,module) DO NOTHING;
 PERFORM 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant ORDER BY module FOR UPDATE;
 SELECT enabled INTO prev FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant AND module=p_module;
 IF prev IS NOT DISTINCT FROM p_enabled THEN RETURN maxinego_internal.get_store_modules(p_tenant); END IF;
 IF p_module='clientes' AND NOT p_enabled AND EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant AND module='fideliza' AND enabled) THEN
   RAISE EXCEPTION 'Deshabilitá Fideliza antes de Clientes' USING ERRCODE='22023';
 END IF;
 IF p_module='fideliza' AND p_enabled THEN
   INSERT INTO maxinego_internal.store_module_entitlements(tenant_id,module,enabled,updated_by)
   VALUES(p_tenant,'clientes',true,actor)
   ON CONFLICT (tenant_id,module) DO UPDATE SET enabled=true,updated_by=actor,updated_at=clock_timestamp() WHERE NOT store_module_entitlements.enabled;
   IF FOUND THEN INSERT INTO maxinego_internal.store_module_changes(tenant_id,module,enabled,changed_by) VALUES(p_tenant,'clientes',true,actor); END IF;
 END IF;
 IF p_module='fideliza' AND NOT p_enabled AND (
  EXISTS(SELECT 1 FROM maxinego_internal.fideliza_programs p WHERE p.tenant_id=p_tenant AND p.enabled)
  OR EXISTS (SELECT 1 FROM maxinego_internal.fideliza_cards c WHERE c.tenant_id=p_tenant AND c.revoked_at IS NULL AND
   (SELECT coalesce(sum(m.delta),0)-count(a.movement_id) FROM maxinego_internal.fideliza_movements m LEFT JOIN maxinego_internal.fideliza_adjustments a ON a.movement_id=m.id WHERE m.tenant_id=c.tenant_id AND m.card_id=c.id) <> 0)
 ) THEN RAISE EXCEPTION 'Pausá las inscripciones y conciliá saldos de Fideliza primero' USING ERRCODE='22023'; END IF;
 IF p_module='billar' AND NOT p_enabled AND (
   EXISTS(SELECT 1 FROM maxinego_internal.billiards_sessions_pilot s WHERE s.tenant_id=p_tenant AND (s.closed_at IS NULL OR (s.settled_at IS NULL AND greatest(0,s.play_cents+s.items_cents-s.advance_cents)>0)))
   OR EXISTS(SELECT 1 FROM maxinego_internal.billiards_reservations_pilot r WHERE r.tenant_id=p_tenant AND r.ends_at>clock_timestamp()
   AND maxinego_internal.billiards_reservation_effective(r.status,r.payment_due_at,r.arrival_due_at,clock_timestamp()) IN ('pending','confirmed','arrived')
   AND NOT maxinego_internal.billiards_reservation_closed(r.tenant_id,r.id))
 ) THEN RAISE EXCEPTION 'Cerrá las cuentas y gestioná las reservas de Billar antes de deshabilitar' USING ERRCODE='22023'; END IF;
 UPDATE maxinego_internal.store_module_entitlements SET enabled=p_enabled,updated_at=clock_timestamp(),updated_by=actor WHERE tenant_id=p_tenant AND module=p_module;
 INSERT INTO maxinego_internal.store_module_changes(tenant_id,module,enabled,changed_by) VALUES(p_tenant,p_module,p_enabled,actor);
 RETURN maxinego_internal.get_store_modules(p_tenant);
END;
$fn$;
