-- Prepare only: no production store, entitlement, appointment or clinical record is changed.
SET LOCAL lock_timeout='4s';
CREATE TABLE maxinego_internal.tirce_salud_transition(
 tenant_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE RESTRICT
 CHECK(tenant_id='9e371582-a1a4-4bcf-bc8a-f389906c51a8'::uuid),
 actor_id uuid NOT NULL REFERENCES auth.users(id),started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 converted_at timestamptz,legacy_appointments integer NOT NULL DEFAULT 0,
 CHECK(legacy_appointments>=0)
);
CREATE TABLE maxinego_internal.tirce_salud_legacy_appointments(
 appointment_id uuid PRIMARY KEY REFERENCES public.appointments(id) ON DELETE RESTRICT,
 tenant_id uuid NOT NULL REFERENCES maxinego_internal.tirce_salud_transition(tenant_id),
 CHECK(tenant_id='9e371582-a1a4-4bcf-bc8a-f389906c51a8'::uuid)
);
ALTER TABLE maxinego_internal.tirce_salud_transition ENABLE ROW LEVEL SECURITY;
ALTER TABLE maxinego_internal.tirce_salud_legacy_appointments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE maxinego_internal.tirce_salud_transition,maxinego_internal.tirce_salud_legacy_appointments FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION maxinego_internal.guard_salud_store_type_pilot()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF TG_OP='UPDATE' THEN
   -- Only this exact one-time transactional transition may cross the Salud boundary.
   IF OLD.id='9e371582-a1a4-4bcf-bc8a-f389906c51a8'::uuid AND NEW.id=OLD.id AND OLD.slug='tirce' AND NEW.slug=OLD.slug
      AND OLD.store_type::text='servicios' AND NEW.store_type::text='salud' AND OLD.status::text='activo' AND NEW.status=OLD.status
      AND OLD.plan_id='pro' AND NEW.plan_id=OLD.plan_id
      AND current_user='postgres'
   THEN
      IF EXISTS(SELECT 1 FROM maxinego_internal.tirce_salud_transition x WHERE x.tenant_id=OLD.id AND x.converted_at IS NULL AND x.actor_id=auth.uid()) THEN RETURN NEW; END IF;
   END IF;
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


-- No private marker lookup with caller privileges: the narrowly scoped trigger
-- only rejects changes to the legacy IDs recorded at conversion.
CREATE FUNCTION maxinego_internal.guard_tirce_salud_legacy() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.tenant_id='9e371582-a1a4-4bcf-bc8a-f389906c51a8'::uuid AND EXISTS(
 SELECT 1 FROM maxinego_internal.tirce_salud_legacy_appointments h WHERE h.appointment_id=OLD.id AND h.tenant_id=OLD.tenant_id
 ) THEN RAISE EXCEPTION 'Cita administrativa histórica de solo lectura' USING ERRCODE='42501'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.guard_tirce_salud_legacy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_tirce_salud_legacy BEFORE UPDATE OR DELETE ON public.appointments FOR EACH ROW EXECUTE FUNCTION maxinego_internal.guard_tirce_salud_legacy();
-- Read-only eligibility check; returns booleans/aggregate counts, never patient data.
CREATE FUNCTION maxinego_internal.tirce_salud_preflight() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE t constant uuid:='9e371582-a1a4-4bcf-bc8a-f389906c51a8';s public.stores%rowtype; history_count integer; busy_count integer; data_exists boolean; contact_ok boolean; staff_ok boolean;
BEGIN
 SELECT * INTO s FROM public.stores WHERE id=t;
 SELECT count(*)::integer,count(*) FILTER(WHERE status='pending' OR (status='confirmed' AND date>=(now() AT TIME ZONE 'America/La_Paz')::date))::integer
 INTO history_count,busy_count FROM public.appointments WHERE tenant_id=t;
 data_exists:=EXISTS(SELECT 1 FROM public.orders WHERE tenant_id=t)
 OR EXISTS(SELECT 1 FROM public.merchant_customer_profiles WHERE tenant_id=t)
 OR EXISTS(SELECT 1 FROM maxinego_internal.fideliza_programs WHERE tenant_id=t)
 OR EXISTS(SELECT 1 FROM maxinego_internal.fideliza_cards WHERE tenant_id=t)
 OR EXISTS(SELECT 1 FROM maxinego_internal.fideliza_movements WHERE tenant_id=t)
 OR EXISTS(SELECT 1 FROM maxinego_internal.referral_live_invitations WHERE tenant_id=t)
 OR EXISTS(SELECT 1 FROM maxinego_internal.referral_live_attributions WHERE tenant_id=t OR referred_tenant=t)
 OR EXISTS(SELECT 1 FROM maxinego_internal.referral_live_reconciliations WHERE tenant_id=t);
 contact_ok:=coalesce(length(regexp_replace(coalesce(nullif(btrim(s.profile->>'whatsapp'),''),s.profile->>'phone',''),'[^0-9]','','g')) BETWEEN 7 AND 15,false);
 staff_ok:=EXISTS(SELECT 1 FROM public.products p JOIN public.professionals f ON f.tenant_id=p.tenant_id AND p.id=ANY(f.service_ids) AND f.is_active
 WHERE p.tenant_id=t AND p.status::text='activo' AND p.is_available AND p.attributes->'is_service'='true'::jsonb
 AND EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.schedule)='array' THEN f.schedule ELSE '[]'::jsonb END)d WHERE d->'isOpen'='true'::jsonb AND d->>'startTime'<d->>'endTime'));
 RETURN jsonb_build_object('eligible',coalesce(s.slug='tirce' AND s.store_type::text='servicios' AND s.plan_id='pro' AND s.status::text='activo' AND busy_count=0 AND NOT data_exists AND contact_ok AND staff_ok
 AND NOT EXISTS(SELECT 1 FROM maxinego_internal.tirce_salud_transition WHERE tenant_id=t)
 AND NOT EXISTS(SELECT 1 FROM maxinego_internal.salud_agenda_release WHERE tenant_id=t)
 AND NOT EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=t AND module NOT IN ('clientes','fideliza','referidos') AND enabled)
 AND NOT EXISTS(SELECT 1 FROM public.products WHERE tenant_id=t AND attributes->'is_service' IS DISTINCT FROM 'true'::jsonb)
 ,false),'history_count',history_count,'pending_or_future',busy_count,'module_records_exist',data_exists,'contact_ok',contact_ok,'staff_ok',staff_ok);
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.tirce_salud_preflight() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION maxinego_internal.tirce_salud_control(op text,confirmation text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET lock_timeout='4s' AS $$
DECLARE t constant uuid:='9e371582-a1a4-4bcf-bc8a-f389906c51a8';actor uuid:=salud_real_private.strong_actor();before_state jsonb;legacy_count integer;
BEGIN
 IF actor IS NULL OR maxinego_internal.is_superadmin() IS NOT TRUE THEN RAISE EXCEPTION 'SuperAdmin con MFA requerido' USING ERRCODE='42501'; END IF;
 IF op='read' THEN RETURN maxinego_internal.tirce_salud_preflight(); END IF;
 IF op IS DISTINCT FROM 'convert' OR confirmation IS DISTINCT FROM 'TIRCE-SALUD-CONFIRMADO-1' THEN RAISE EXCEPTION 'Confirmación explícita requerida' USING ERRCODE='42501'; END IF;
 -- Short transactional lock prevents a new legacy appointment, order, or
 -- commercial record racing the eligibility check. On contention: abort.
 LOCK TABLE public.appointments,public.orders,public.merchant_customer_profiles,maxinego_internal.fideliza_programs,
 maxinego_internal.fideliza_cards,maxinego_internal.fideliza_movements,maxinego_internal.referral_live_invitations,
 maxinego_internal.referral_live_attributions,maxinego_internal.referral_live_reconciliations IN SHARE ROW EXCLUSIVE MODE;
 PERFORM 1 FROM public.stores WHERE id=t FOR UPDATE;
 PERFORM 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=t ORDER BY module FOR UPDATE;
 before_state:=maxinego_internal.tirce_salud_preflight();
 IF before_state->>'eligible' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Tirce no cumple las condiciones de migración; revisar' USING ERRCODE='22023'; END IF;
 -- Preserve original entitlements as historical audit via the existing authorized setter.
 IF EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=t AND module='fideliza' AND enabled)
 THEN PERFORM maxinego_internal.set_store_module(t,'fideliza',false); END IF;
 IF EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=t AND module='clientes' AND enabled)
 THEN PERFORM maxinego_internal.set_store_module(t,'clientes',false); END IF;
 IF EXISTS(SELECT 1 FROM maxinego_internal.store_module_entitlements WHERE tenant_id=t AND module='referidos' AND enabled)
 THEN PERFORM maxinego_internal.set_store_module(t,'referidos',false); END IF;
 INSERT INTO maxinego_internal.tirce_salud_transition(tenant_id,actor_id) VALUES(t,actor);
 INSERT INTO maxinego_internal.tirce_salud_legacy_appointments(appointment_id,tenant_id) SELECT id,tenant_id FROM public.appointments WHERE tenant_id=t;
 GET DIAGNOSTICS legacy_count=ROW_COUNT;
 INSERT INTO maxinego_internal.salud_agenda_release(tenant_id,enabled,changed_by) VALUES(t,true,actor);
 UPDATE public.stores SET store_type='salud' WHERE id=t AND store_type::text='servicios' AND slug='tirce';
 IF NOT FOUND THEN RAISE EXCEPTION 'Transición no aplicada' USING ERRCODE='22023'; END IF;
 UPDATE maxinego_internal.tirce_salud_transition SET converted_at=clock_timestamp(),legacy_appointments=legacy_count WHERE tenant_id=t;
 RETURN jsonb_build_object('converted',true,'legacy_appointments',legacy_count,'clinical_locked',true);
END $$;
REVOKE ALL ON FUNCTION maxinego_internal.tirce_salud_control(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.tirce_salud_control(text,text) TO authenticated;
CREATE FUNCTION public.tirce_salud_control(p_operation text,p_confirmation text DEFAULT NULL) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.tirce_salud_control(p_operation,p_confirmation) $$;
REVOKE ALL ON FUNCTION public.tirce_salud_control(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tirce_salud_control(text,text) TO authenticated;
