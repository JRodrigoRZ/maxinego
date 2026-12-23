-- Billar es un quinto rubro, no un complemento que se habilita manualmente.
-- No reclasifica, activa ni modifica comercios existentes. El Laboratorio y
-- los accesos anteriores conservan su aislamiento y permisos.
SET LOCAL lock_timeout='4s';
ALTER TYPE public.store_type ADD VALUE IF NOT EXISTS 'billar';

-- La comparación por texto evita utilizar el nuevo valor de enum antes de COMMIT.
-- El rubro Billar se selecciona al crear un comercio; los cambios de rubro hacia
-- o desde Billar requieren un flujo administrativo de conversión futuro. Así
-- ningún administrador de otro comercio puede concederse permisos ni ocultar
-- sesiones/cuentas existentes cambiando directamente stores.store_type.
CREATE FUNCTION maxinego_internal.guard_store_billar_type()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
BEGIN
 IF OLD.store_type IS DISTINCT FROM NEW.store_type AND
    (OLD.store_type::text='billar' OR NEW.store_type::text='billar') THEN
   RAISE EXCEPTION 'El rubro Billar se define al crear el comercio; una conversión requiere un flujo administrativo específico' USING ERRCODE='42501';
 END IF;
 RETURN NULL;
END;
$guard$;
REVOKE ALL ON FUNCTION maxinego_internal.guard_store_billar_type() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER stores_guard_billar_type AFTER UPDATE ON public.stores FOR EACH ROW
WHEN (OLD.store_type IS DISTINCT FROM NEW.store_type)
EXECUTE FUNCTION maxinego_internal.guard_store_billar_type();

CREATE OR REPLACE FUNCTION maxinego_internal.module_enabled(p_tenant uuid,p_module text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce(auth.uid() IS NOT NULL AND maxinego_internal.is_tenant_admin(p_tenant) IS TRUE
  AND p_module IN ('clientes','fideliza','referidos','billar')
  AND EXISTS(SELECT 1 FROM public.stores s WHERE s.id=p_tenant AND
   (s.id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid OR
    (s.status::text IN ('activo','prueba') AND s.plan_id::text IN ('basic','pro') AND
     ((p_module='billar' AND s.store_type::text='billar') OR
      ((p_module<>'billar' OR s.store_type::text IN ('servicios','general')) AND
       EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements e WHERE e.tenant_id=s.id AND e.module=p_module AND e.enabled)))
     AND (p_module<>'fideliza' OR EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements e WHERE e.tenant_id=s.id AND e.module='clientes' AND e.enabled))
    )
   )),false)
$fn$;
CREATE OR REPLACE FUNCTION maxinego_internal.module_enabled_locked(p_tenant uuid,p_module text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF auth.uid() IS NULL OR maxinego_internal.is_tenant_admin(p_tenant) IS NOT TRUE OR p_module IS NULL OR p_module NOT IN ('clientes','fideliza','referidos','billar') THEN RETURN false; END IF;
 IF p_tenant IS DISTINCT FROM '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid THEN
   -- Las operaciones de Billar nativo no dependen de una fila de permisos.
   -- Bloquear el comercio primero serializa altas/bajas administrativas.
   IF p_module='billar' THEN
     PERFORM 1 FROM public.stores WHERE id=p_tenant FOR SHARE;
   END IF;
   PERFORM 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=p_tenant AND module=p_module FOR SHARE;
 END IF;
 RETURN maxinego_internal.module_enabled(p_tenant,p_module);
END;
$fn$;
CREATE OR REPLACE FUNCTION maxinego_internal.set_store_module(p_tenant uuid,p_module text,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE v_store public.stores%ROWTYPE; actor uuid:=auth.uid(); prev boolean;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'Solo SuperAdmin puede habilitar módulos' USING ERRCODE='42501'; END IF;
 IF p_module IS NULL OR p_module NOT IN ('clientes','fideliza','referidos','billar') OR p_enabled IS NULL THEN RAISE EXCEPTION 'Módulo inválido' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_store FROM public.stores WHERE id=p_tenant FOR UPDATE;
 IF v_store.id IS NULL OR p_tenant='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid THEN RAISE EXCEPTION 'El Laboratorio conserva sus módulos de prueba' USING ERRCODE='22023'; END IF;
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
