-- Data plane prepared behind the locked 1D foundation. No production centre is unlocked.
SET LOCAL lock_timeout='4s';
CREATE TABLE salud_real_private.patients(
 centre_id uuid NOT NULL REFERENCES salud_real_private.centres(centre_id) ON DELETE RESTRICT,
 id uuid NOT NULL, full_name text NOT NULL CHECK(length(btrim(full_name)) BETWEEN 2 AND 160),
 birth_date date NOT NULL CHECK(birth_date>=DATE '1900-01-01'),
 owner_id uuid NOT NULL, verified_by uuid NOT NULL, verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 consent_version text, consent_at timestamptz, consent_by uuid,
 PRIMARY KEY(centre_id,id),
 FOREIGN KEY(centre_id,owner_id) REFERENCES salud_real_private.staff(centre_id,user_id),
 FOREIGN KEY(centre_id,verified_by) REFERENCES salud_real_private.staff(centre_id,user_id),
 FOREIGN KEY(centre_id,consent_by) REFERENCES salud_real_private.staff(centre_id,user_id),
 CHECK((consent_at IS NULL AND consent_version IS NULL AND consent_by IS NULL) OR
 (consent_at IS NOT NULL AND consent_version IS NOT NULL AND consent_by IS NOT NULL))
);
CREATE UNIQUE INDEX real_patients_identity_guard ON salud_real_private.patients(centre_id,lower(btrim(full_name)),birth_date);
CREATE INDEX real_patients_owner_idx ON salud_real_private.patients(centre_id,owner_id);
CREATE TABLE salud_real_private.consents(
 centre_id uuid NOT NULL,patient_id uuid NOT NULL,version text NOT NULL,recorded_by uuid NOT NULL,recorded_at timestamptz NOT NULL,
 PRIMARY KEY(centre_id,patient_id,recorded_at),
 FOREIGN KEY(centre_id,patient_id) REFERENCES salud_real_private.patients(centre_id,id),
 FOREIGN KEY(centre_id,recorded_by) REFERENCES salud_real_private.staff(centre_id,user_id)
);
CREATE TABLE salud_real_private.consultations(
 centre_id uuid NOT NULL,patient_id uuid NOT NULL,id uuid NOT NULL,author_id uuid NOT NULL,
 body jsonb NOT NULL,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),closed_at timestamptz,
 PRIMARY KEY(centre_id,patient_id,id),
 FOREIGN KEY(centre_id,patient_id) REFERENCES salud_real_private.patients(centre_id,id),
 FOREIGN KEY(centre_id,author_id) REFERENCES salud_real_private.staff(centre_id,user_id)
);
CREATE TABLE salud_real_private.addenda(
 centre_id uuid NOT NULL,patient_id uuid NOT NULL,consultation_id uuid NOT NULL,id uuid NOT NULL,author_id uuid NOT NULL,
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 5000),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(centre_id,patient_id,consultation_id,id),
 FOREIGN KEY(centre_id,patient_id,consultation_id) REFERENCES salud_real_private.consultations(centre_id,patient_id,id),
 FOREIGN KEY(centre_id,author_id) REFERENCES salud_real_private.staff(centre_id,user_id)
);
CREATE TABLE salud_real_private.access_audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,centre_id uuid NOT NULL REFERENCES salud_real_private.centres(centre_id),
 actor_id uuid NOT NULL,patient_id uuid,action text NOT NULL,allowed boolean NOT NULL,
 happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(centre_id,actor_id) REFERENCES salud_real_private.staff(centre_id,user_id)
);
CREATE TABLE salud_real_private.session_use(
 session_id uuid PRIMARY KEY, centre_id uuid NOT NULL,user_id uuid NOT NULL,last_seen timestamptz NOT NULL,
 FOREIGN KEY(centre_id,user_id) REFERENCES salud_real_private.staff(centre_id,user_id)
);
CREATE TABLE salud_real_private.visits(
 centre_id uuid NOT NULL,patient_id uuid NOT NULL,appointment_id uuid NOT NULL UNIQUE REFERENCES public.appointments(id) ON DELETE RESTRICT,
 professional_id uuid NOT NULL,arrived_by uuid NOT NULL,arrived_at timestamptz NOT NULL DEFAULT clock_timestamp(),attended_at timestamptz,
 PRIMARY KEY(centre_id,patient_id,appointment_id),
 FOREIGN KEY(centre_id,patient_id) REFERENCES salud_real_private.patients(centre_id,id),
 FOREIGN KEY(centre_id,professional_id) REFERENCES salud_real_private.staff(centre_id,user_id),
 FOREIGN KEY(centre_id,arrived_by) REFERENCES salud_real_private.staff(centre_id,user_id)
);
CREATE TABLE salud_real_private.referrals(
 centre_id uuid NOT NULL,patient_id uuid NOT NULL,id uuid NOT NULL,issuer_id uuid NOT NULL,recipient_id uuid NOT NULL,
 purpose text NOT NULL CHECK(length(btrim(purpose)) BETWEEN 1 AND 200),consent_version text NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,revoked_at timestamptz,snapshot jsonb NOT NULL,
 PRIMARY KEY(centre_id,patient_id,id),
 FOREIGN KEY(centre_id,patient_id) REFERENCES salud_real_private.patients(centre_id,id),
 FOREIGN KEY(centre_id,issuer_id) REFERENCES salud_real_private.staff(centre_id,user_id),
 FOREIGN KEY(centre_id,recipient_id) REFERENCES salud_real_private.staff(centre_id,user_id),
 CHECK(issuer_id<>recipient_id AND expires_at>granted_at)
);
CREATE INDEX real_referral_recipient ON salud_real_private.referrals(centre_id,recipient_id,expires_at) WHERE revoked_at IS NULL;
CREATE TABLE salud_real_private.copy_requests(
 centre_id uuid NOT NULL,patient_id uuid NOT NULL,id uuid NOT NULL,requested_by uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),prepared_by uuid,prepared_at timestamptz,snapshot jsonb,
 delivered_by uuid,delivered_at timestamptz,
 PRIMARY KEY(centre_id,patient_id,id),
 FOREIGN KEY(centre_id,patient_id) REFERENCES salud_real_private.patients(centre_id,id),
 FOREIGN KEY(centre_id,requested_by) REFERENCES salud_real_private.staff(centre_id,user_id),
 FOREIGN KEY(centre_id,prepared_by) REFERENCES salud_real_private.staff(centre_id,user_id),
 FOREIGN KEY(centre_id,delivered_by) REFERENCES salud_real_private.staff(centre_id,user_id),
 CHECK((prepared_at IS NULL AND snapshot IS NULL AND prepared_by IS NULL) OR (prepared_at IS NOT NULL AND snapshot IS NOT NULL AND prepared_by IS NOT NULL)),
 CHECK((delivered_at IS NULL AND delivered_by IS NULL) OR (delivered_at IS NOT NULL AND prepared_at IS NOT NULL AND delivered_by IS NOT NULL))
);
CREATE UNIQUE INDEX real_copy_pending ON salud_real_private.copy_requests(centre_id,patient_id) WHERE delivered_at IS NULL;
ALTER TABLE salud_real_private.visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.copy_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.addenda ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.access_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE salud_real_private.session_use ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA salud_real_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA salud_real_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER clinical_consents_immutable BEFORE UPDATE OR DELETE ON salud_real_private.consents FOR EACH ROW EXECUTE FUNCTION salud_real_private.immutable_audit();
CREATE TRIGGER clinical_addenda_immutable BEFORE UPDATE OR DELETE ON salud_real_private.addenda FOR EACH ROW EXECUTE FUNCTION salud_real_private.immutable_audit();
CREATE TRIGGER clinical_access_audit_immutable BEFORE UPDATE OR DELETE ON salud_real_private.access_audit FOR EACH ROW EXECUTE FUNCTION salud_real_private.immutable_audit();
CREATE FUNCTION salud_real_private.consultation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Consulta inmutable' USING ERRCODE='42501'; END IF;
 IF (NEW.centre_id,NEW.patient_id,NEW.id,NEW.author_id,NEW.created_at) IS DISTINCT FROM (OLD.centre_id,OLD.patient_id,OLD.id,OLD.author_id,OLD.created_at)
 THEN RAISE EXCEPTION 'Consulta intransferible' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION salud_real_private.consultation_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER clinical_consultation_immutable BEFORE UPDATE OR DELETE ON salud_real_private.consultations FOR EACH ROW EXECUTE FUNCTION salud_real_private.consultation_guard();
CREATE FUNCTION salud_real_private.valid_body(b jsonb,spec text,closing boolean) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN jsonb_typeof(b)='object' THEN
 b ?& ARRAY['reason','background','assessment','plan','detail','specialty'] AND
 (SELECT count(*)=6 FROM jsonb_object_keys(b)) AND b->>'specialty'=spec AND
 octet_length(b::text)<=16000 AND
 NOT EXISTS(SELECT 1 FROM jsonb_each(b) v WHERE jsonb_typeof(v.value)<>'string' OR length(v.value#>>'{}')>5000) AND
 (NOT closing OR (length(btrim(b->>'reason'))>0 AND length(btrim(b->>'assessment'))>0 AND length(btrim(b->>'plan'))>0))
 ELSE false END
$$;
REVOKE ALL ON FUNCTION salud_real_private.valid_body(jsonb,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
-- Snapshots are generated server-side: only closed, same-patient consultations.
CREATE FUNCTION salud_real_private.snapshot(c uuid,p uuid,selected uuid[] DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'author_id',q.author_id,'body',q.body,'created_at',q.created_at,'closed_at',q.closed_at,
 'addenda',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'body',a.body,'created_at',a.created_at) ORDER BY a.created_at,a.id)
 FROM salud_real_private.addenda a WHERE (a.centre_id,a.patient_id,a.consultation_id)=(q.centre_id,q.patient_id,q.id)),'[]'::jsonb))
 ORDER BY q.closed_at,q.id),'[]'::jsonb)
 FROM salud_real_private.consultations q WHERE q.centre_id=c AND q.patient_id=p AND q.closed_at IS NOT NULL AND (selected IS NULL OR q.id=ANY(selected))
$$;
REVOKE ALL ON FUNCTION salud_real_private.snapshot(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
-- Guard append-only visits, referrals, and copies even against accidental privileged mutation.
CREATE FUNCTION salud_real_private.lifecycle_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Registro clínico intransferible' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME='visits' THEN
  IF (to_jsonb(NEW)-'attended_at') IS DISTINCT FROM (to_jsonb(OLD)-'attended_at') OR OLD.attended_at IS NOT NULL THEN
   RAISE EXCEPTION 'Visita inmutable' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='referrals' THEN
  IF (to_jsonb(NEW)-'revoked_at') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at') OR OLD.revoked_at IS NOT NULL THEN
   RAISE EXCEPTION 'Derivación inmutable' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='copy_requests' THEN
  IF (to_jsonb(NEW)-ARRAY['prepared_at','prepared_by','snapshot','delivered_at','delivered_by']) IS DISTINCT FROM
   (to_jsonb(OLD)-ARRAY['prepared_at','prepared_by','snapshot','delivered_at','delivered_by']) OR OLD.delivered_at IS NOT NULL OR
   (OLD.prepared_at IS NOT NULL AND (NEW.prepared_at,NEW.prepared_by,NEW.snapshot) IS DISTINCT FROM (OLD.prepared_at,OLD.prepared_by,OLD.snapshot)) THEN
   RAISE EXCEPTION 'Copia inmutable' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION salud_real_private.lifecycle_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER real_visits_lifecycle BEFORE UPDATE OR DELETE ON salud_real_private.visits FOR EACH ROW EXECUTE FUNCTION salud_real_private.lifecycle_guard();
CREATE TRIGGER real_referrals_lifecycle BEFORE UPDATE OR DELETE ON salud_real_private.referrals FOR EACH ROW EXECUTE FUNCTION salud_real_private.lifecycle_guard();
CREATE TRIGGER real_copies_lifecycle BEFORE UPDATE OR DELETE ON salud_real_private.copy_requests FOR EACH ROW EXECUTE FUNCTION salud_real_private.lifecycle_guard();
-- The locked state is not removed by this migration. Tests simulate an approved future unlock only on local fixtures.
CREATE FUNCTION salud_real_private.records(c uuid,p uuid,op text,input jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=salud_real_private.strong_actor(); sid uuid; cfg salud_real_private.centres%rowtype;
 member salud_real_private.staff%rowtype; pat salud_real_private.patients%rowtype; entry salud_real_private.consultations%rowtype;
 target uuid; other uuid; b jsonb; result jsonb; birth date; seen timestamptz; session_created timestamptz; ids uuid[]; snap jsonb; expiry timestamptz; page_no integer:=0; stamp timestamptz;
BEGIN
 IF actor IS NULL OR c IS NULL OR maxinego_internal.is_superadmin() IS TRUE OR
 EXISTS(SELECT 1 FROM public.store_users m WHERE m.user_id=actor AND m.is_active) OR
 EXISTS(SELECT 1 FROM salud_private.members m WHERE m.user_id=actor)
 THEN RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
 SELECT * INTO cfg FROM salud_real_private.centres g WHERE g.centre_id=c FOR SHARE;
 IF NOT FOUND OR cfg.locked OR cfg.clinical_reviewed_at IS NULL OR cfg.recovery_reviewed_at IS NULL OR cfg.privacy_version IS NULL OR
 NOT EXISTS(SELECT 1 FROM public.stores s WHERE s.id=c AND s.store_type::text='salud' AND s.status::text='activo') OR
 maxinego_internal.salud_agenda_state(c)<>'enabled_active'
 THEN RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
 SELECT * INTO member FROM salud_real_private.staff m WHERE m.centre_id=c AND m.user_id=actor AND m.active FOR SHARE;
 IF NOT FOUND OR (member.role='professional' AND NOT EXISTS(SELECT 1 FROM public.professionals f WHERE f.id=member.professional_id AND f.tenant_id=c AND f.is_active)) THEN
 RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
 -- Clinical inactivity/absolute session limits; no refreshing an expired clinical session.
 sid:=(auth.jwt()->>'session_id')::uuid;
 SELECT s.created_at INTO session_created FROM auth.sessions s WHERE s.id=sid AND s.user_id=actor;
 IF session_created IS NULL OR session_created<clock_timestamp()-interval '8 hours' THEN RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
 INSERT INTO salud_real_private.session_use(session_id,centre_id,user_id,last_seen)
 SELECT sid,c,actor,clock_timestamp() WHERE session_created>=clock_timestamp()-interval '15 minutes'
 ON CONFLICT(session_id) DO NOTHING;
 SELECT u.last_seen INTO seen FROM salud_real_private.session_use u WHERE u.session_id=sid AND u.centre_id=c AND u.user_id=actor FOR UPDATE;
 IF NOT FOUND OR seen<clock_timestamp()-interval '15 minutes' THEN RETURN jsonb_build_object('ok',false,'error','access_denied'); END IF;
 UPDATE salud_real_private.session_use SET last_seen=clock_timestamp() WHERE session_id=sid;
 IF op IS NULL OR NOT(op=ANY(ARRAY['profile','directory','list','register','record_consent','open','create_draft','save_draft','close','addendum','intakes','link_visit','attend','refer','revoke','referrals','request_copy','prepare_copy','read_copy','deliver_copy','copy_status'])) THEN op:='unknown'; END IF;
 IF jsonb_typeof(input) IS DISTINCT FROM 'object' OR octet_length(input::text)>18000 THEN op:='unknown'; END IF;
 IF op='profile' THEN result:=jsonb_build_object('user_id',actor,'role',member.role,'specialty',member.specialty,'privacy_version',cfg.privacy_version);
 ELSIF op='directory' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'professional_id',m.professional_id,'name',f.name,'specialty',m.specialty) ORDER BY f.name),'[]'::jsonb)
 INTO result FROM salud_real_private.staff m JOIN public.professionals f ON f.tenant_id=m.centre_id AND f.id=m.professional_id AND f.is_active
 WHERE m.centre_id=c AND m.role='professional' AND m.active AND m.user_id<>actor;
 ELSIF op='intakes' AND member.role='reception' THEN
 SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO result FROM (SELECT a.id,a.customer_name,a.date,a.start_time,m.user_id AS owner_id FROM public.appointments a JOIN salud_real_private.staff m ON m.centre_id=a.tenant_id AND m.professional_id=a.professional_id AND m.active AND m.role='professional' WHERE a.tenant_id=c AND a.status='confirmed' AND a.health_consent_version='SALUD-AGENDA-1' AND NOT EXISTS(SELECT 1 FROM salud_real_private.visits v WHERE v.appointment_id=a.id) ORDER BY a.date DESC,a.start_time LIMIT 100)x;
 ELSIF op='list' THEN
 SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO result FROM (
 SELECT t.id,t.full_name,t.birth_date,t.owner_id,t.verified_at,CASE WHEN t.owner_id=actor THEN t.consent_at END consent_at,CASE WHEN member.role='reception' THEN 'reception' WHEN t.owner_id=actor THEN 'owner' ELSE 'referral' END access
 FROM salud_real_private.patients t WHERE t.centre_id=c AND (member.role='reception' OR t.owner_id=actor OR (t.consent_version=cfg.privacy_version AND EXISTS(SELECT 1 FROM salud_real_private.referrals f JOIN salud_real_private.staff m ON (m.centre_id,m.user_id)=(f.centre_id,f.issuer_id) WHERE f.centre_id=c AND f.patient_id=t.id AND f.recipient_id=actor AND f.issuer_id=t.owner_id AND f.consent_version=cfg.privacy_version AND m.active AND f.revoked_at IS NULL AND f.expires_at>clock_timestamp())))
 AND (length(btrim(coalesce(input->>'query',''))) BETWEEN 0 AND 100)
 AND strpos(lower(t.full_name),lower(btrim(coalesce(input->>'query',''))))>0 ORDER BY t.full_name,t.id LIMIT 100
 ) x;
 ELSIF op='register' AND member.role='reception' AND p IS NOT NULL AND input->'identity_verified'='true'::jsonb THEN
 BEGIN other:=(input->>'owner_id')::uuid;birth:=(input->>'birth_date')::date; EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN other:=NULL;END;
 IF other IS NOT NULL AND birth BETWEEN DATE '1900-01-01' AND CURRENT_DATE AND length(btrim(input->>'full_name')) BETWEEN 2 AND 160
 AND EXISTS(SELECT 1 FROM salud_real_private.staff m JOIN public.professionals f ON f.id=m.professional_id AND f.tenant_id=m.centre_id
 WHERE m.centre_id=c AND m.user_id=other AND m.role='professional' AND m.active AND f.is_active) THEN
 INSERT INTO salud_real_private.patients(centre_id,id,full_name,birth_date,owner_id,verified_by) VALUES(c,p,btrim(input->>'full_name'),birth,other,actor)
 ON CONFLICT(centre_id,id) DO NOTHING;
 SELECT jsonb_build_object('id',t.id) INTO result FROM salud_real_private.patients t WHERE t.centre_id=c AND t.id=p
 AND t.full_name=btrim(input->>'full_name') AND t.birth_date=birth AND t.owner_id=other;
 END IF;
 ELSE
 SELECT * INTO pat FROM salud_real_private.patients t WHERE t.centre_id=c AND t.id=p FOR UPDATE;
 IF FOUND AND op='link_visit' AND member.role='reception' AND input->'identity_verified'='true'::jsonb THEN
   BEGIN target:=(input->>'appointment_id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
   IF target IS NOT NULL AND EXISTS(SELECT 1 FROM public.appointments a JOIN salud_real_private.staff m ON m.centre_id=a.tenant_id AND m.professional_id=a.professional_id AND m.active
      WHERE a.id=target AND a.tenant_id=c AND a.status='confirmed' AND a.health_consent_version='SALUD-AGENDA-1' AND m.user_id=pat.owner_id AND lower(btrim(a.customer_name))=lower(btrim(pat.full_name))) THEN
    INSERT INTO salud_real_private.visits(centre_id,patient_id,appointment_id,professional_id,arrived_by) VALUES(c,p,target,pat.owner_id,actor) ON CONFLICT(appointment_id) DO NOTHING;
    SELECT jsonb_build_object('appointment_id',v.appointment_id) INTO result FROM salud_real_private.visits v WHERE v.centre_id=c AND v.patient_id=p AND v.appointment_id=target;
   END IF;
  ELSIF FOUND AND op='copy_status' AND (member.role='reception' OR pat.owner_id=actor) THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'requested_at',q.requested_at,'prepared_at',q.prepared_at,'delivered_at',q.delivered_at) ORDER BY q.requested_at DESC),'[]'::jsonb) INTO result FROM salud_real_private.copy_requests q WHERE q.centre_id=c AND q.patient_id=p;
  ELSIF FOUND AND op='request_copy' AND (member.role='reception' OR pat.owner_id=actor) AND input->'identity_verified'='true'::jsonb THEN
   BEGIN target:=(input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
   IF target IS NOT NULL THEN INSERT INTO salud_real_private.copy_requests(centre_id,patient_id,id,requested_by) VALUES(c,p,target,actor) ON CONFLICT DO NOTHING;
    SELECT jsonb_build_object('id',q.id) INTO result FROM salud_real_private.copy_requests q WHERE q.centre_id=c AND q.patient_id=p AND q.delivered_at IS NULL;
   END IF;
  ELSIF FOUND AND op='deliver_copy' AND member.role='reception' AND input->'identity_verified'='true'::jsonb THEN
   BEGIN target:=(input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
   UPDATE salud_real_private.copy_requests SET delivered_at=clock_timestamp(),delivered_by=actor WHERE centre_id=c AND patient_id=p AND id=target AND prepared_at IS NOT NULL AND delivered_at IS NULL RETURNING jsonb_build_object('id',id) INTO result;
  ELSIF FOUND AND op='open' AND member.role='professional' AND pat.owner_id<>actor AND pat.consent_version=cfg.privacy_version THEN
   SELECT jsonb_build_object('access','referral','patient',jsonb_build_object('id',pat.id,'full_name',pat.full_name,'birth_date',pat.birth_date),
    'grants',jsonb_agg(jsonb_build_object('id',f.id,'expires_at',f.expires_at,'entries',f.snapshot) ORDER BY f.granted_at))
   INTO result FROM salud_real_private.referrals f JOIN salud_real_private.staff m ON (m.centre_id,m.user_id)=(f.centre_id,f.issuer_id)
   WHERE f.centre_id=c AND f.patient_id=p AND f.recipient_id=actor AND f.issuer_id=pat.owner_id AND f.consent_version=cfg.privacy_version AND m.active AND f.revoked_at IS NULL AND f.expires_at>clock_timestamp()
   HAVING count(*)>0;
  ELSIF FOUND AND member.role='professional' AND pat.owner_id=actor THEN
 IF op='record_consent' AND input->'accepted'='true'::jsonb AND input->>'version'=cfg.privacy_version THEN
 UPDATE salud_real_private.patients SET consent_version=cfg.privacy_version,consent_at=clock_timestamp(),consent_by=actor
 WHERE centre_id=c AND id=p AND consent_version IS DISTINCT FROM cfg.privacy_version RETURNING consent_at INTO stamp;
 IF FOUND THEN INSERT INTO salud_real_private.consents(centre_id,patient_id,version,recorded_by,recorded_at) VALUES(c,p,cfg.privacy_version,actor,stamp); END IF;
 result:=jsonb_build_object('consent',true);
 ELSIF op='open' AND pat.consent_at IS NOT NULL THEN
 IF input ? 'page' AND coalesce(input->>'page','') ~ '^[0-9]{1,5}$' THEN page_no:=(input->>'page')::integer; END IF;
 SELECT jsonb_build_object('access','owner','page',page_no,'total_consultations',(SELECT count(*) FROM salud_real_private.consultations t WHERE t.centre_id=c AND t.patient_id=p),'visits',coalesce((SELECT jsonb_agg(jsonb_build_object('appointment_id',v.appointment_id,'arrived_at',v.arrived_at,'attended_at',v.attended_at) ORDER BY v.arrived_at DESC) FROM salud_real_private.visits v WHERE v.centre_id=c AND v.patient_id=p),'[]'::jsonb),'patient',jsonb_build_object('id',pat.id,'full_name',pat.full_name,'birth_date',pat.birth_date,'consent_at',pat.consent_at,'consent_version',pat.consent_version),
 'consultations',coalesce(jsonb_agg(jsonb_build_object('id',q.id,'author_id',q.author_id,'revision',q.revision,'body',q.body,'updated_at',q.updated_at,'closed_at',q.closed_at,
 'addenda',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'body',a.body,'created_at',a.created_at) ORDER BY a.created_at) FROM salud_real_private.addenda a
 WHERE (a.centre_id,a.patient_id,a.consultation_id)=(q.centre_id,q.patient_id,q.id)),'[]'::jsonb)) ORDER BY q.created_at,q.id) FILTER(WHERE q.id IS NOT NULL),'[]'::jsonb))
 INTO result FROM (SELECT * FROM salud_real_private.consultations WHERE centre_id=c AND patient_id=p ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET page_no*50) q;
 ELSIF op='attend' THEN
 BEGIN target:=(input->>'appointment_id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
 UPDATE salud_real_private.visits SET attended_at=clock_timestamp() WHERE centre_id=c AND patient_id=p AND appointment_id=target AND professional_id=actor AND attended_at IS NULL RETURNING jsonb_build_object('appointment_id',appointment_id) INTO result;
 ELSIF op='referrals' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'recipient_id',f.recipient_id,'expires_at',f.expires_at,'revoked_at',f.revoked_at,'purpose',f.purpose) ORDER BY f.granted_at DESC),'[]'::jsonb) INTO result FROM salud_real_private.referrals f WHERE f.centre_id=c AND f.patient_id=p AND f.issuer_id=actor;
 ELSIF op='revoke' THEN
 BEGIN target:=(input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
 UPDATE salud_real_private.referrals SET revoked_at=clock_timestamp() WHERE centre_id=c AND patient_id=p AND id=target AND issuer_id=actor AND revoked_at IS NULL RETURNING jsonb_build_object('id',id) INTO result;
 ELSIF op='refer' AND pat.consent_version=cfg.privacy_version AND input->'consent'='true'::jsonb AND input->>'version'=cfg.privacy_version AND length(btrim(input->>'purpose')) BETWEEN 1 AND 200 AND input->>'duration' IN ('24h','7d') AND jsonb_typeof(input->'consultations')='array' THEN
 BEGIN target:=(input->>'id')::uuid; other:=(input->>'recipient_id')::uuid; SELECT array_agg(DISTINCT v::uuid) INTO ids FROM jsonb_array_elements_text(input->'consultations') v; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
 IF target IS NOT NULL AND other<>actor AND cardinality(ids) BETWEEN 1 AND 10 AND EXISTS(SELECT 1 FROM salud_real_private.staff m WHERE m.centre_id=c AND m.user_id=other AND m.active AND m.role='professional') THEN
  snap:=salud_real_private.snapshot(c,p,ids);
  IF jsonb_array_length(snap)=cardinality(ids) THEN
   expiry:=clock_timestamp()+CASE WHEN input->>'duration'='24h' THEN interval '24 hours' ELSE interval '7 days' END;
   INSERT INTO salud_real_private.referrals(centre_id,patient_id,id,issuer_id,recipient_id,purpose,consent_version,expires_at,snapshot) VALUES(c,p,target,actor,other,btrim(input->>'purpose'),cfg.privacy_version,expiry,snap) ON CONFLICT DO NOTHING;
   SELECT jsonb_build_object('id',f.id,'expires_at',f.expires_at) INTO result FROM salud_real_private.referrals f WHERE (f.centre_id,f.patient_id,f.id,f.issuer_id,f.recipient_id)=(c,p,target,actor,other) AND f.revoked_at IS NULL AND f.snapshot=snap AND f.purpose=btrim(input->>'purpose');
  END IF;
 END IF;
 ELSIF op='prepare_copy' AND pat.consent_at IS NOT NULL THEN
 BEGIN target:=(input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
 IF target IS NOT NULL AND (SELECT count(*) FROM salud_real_private.consultations q WHERE q.centre_id=c AND q.patient_id=p AND q.closed_at IS NOT NULL)<=250 THEN
 snap:=salud_real_private.snapshot(c,p);
 UPDATE salud_real_private.copy_requests SET snapshot=snap,prepared_by=actor,prepared_at=clock_timestamp() WHERE centre_id=c AND patient_id=p AND id=target AND prepared_at IS NULL RETURNING jsonb_build_object('id',id) INTO result;
 END IF;
 ELSIF op='read_copy' THEN
 BEGIN target:=(input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL; END;
 SELECT jsonb_build_object('entries',q.snapshot) INTO result FROM salud_real_private.copy_requests q WHERE q.centre_id=c AND q.patient_id=p AND q.id=target AND q.prepared_at IS NOT NULL;
 ELSIF pat.consent_version=cfg.privacy_version AND pat.consent_at IS NOT NULL AND op IN ('create_draft','save_draft','close','addendum') THEN
 BEGIN target:=(input->>'id')::uuid; EXCEPTION WHEN invalid_text_representation THEN target:=NULL;END;
 b:=input->'body';
 IF target IS NOT NULL AND op='create_draft' AND salud_real_private.valid_body(b,member.specialty,false) THEN
 INSERT INTO salud_real_private.consultations(centre_id,patient_id,id,author_id,body) VALUES(c,p,target,actor,b)
 ON CONFLICT(centre_id,patient_id,id) DO NOTHING;
 SELECT jsonb_build_object('id',q.id,'revision',q.revision) INTO result FROM salud_real_private.consultations q
 WHERE q.centre_id=c AND q.patient_id=p AND q.id=target AND q.author_id=actor AND q.body=b AND q.closed_at IS NULL;
 ELSIF target IS NOT NULL AND op IN ('save_draft','close') AND input->>'revision' ~ '^[1-9][0-9]{0,8}$' THEN
 SELECT * INTO entry FROM salud_real_private.consultations q WHERE (q.centre_id,q.patient_id,q.id)=(c,p,target) AND q.author_id=actor FOR UPDATE;
 IF FOUND AND entry.closed_at IS NULL AND entry.revision=(input->>'revision')::integer AND
 salud_real_private.valid_body(b,member.specialty,op='close') THEN
 UPDATE salud_real_private.consultations SET body=b,revision=revision+1,updated_at=clock_timestamp(),closed_at=CASE WHEN op='close' THEN clock_timestamp() ELSE NULL END
 WHERE (centre_id,patient_id,id)=(c,p,target) RETURNING jsonb_build_object('id',id,'revision',revision,'closed_at',closed_at) INTO result;
 END IF;
 ELSIF target IS NOT NULL AND op='addendum' AND length(btrim(input->>'text')) BETWEEN 1 AND 5000 THEN
 BEGIN other:=(input->>'addendum_id')::uuid; EXCEPTION WHEN invalid_text_representation THEN other:=NULL;END;
 IF other IS NOT NULL AND EXISTS(SELECT 1 FROM salud_real_private.consultations q WHERE (q.centre_id,q.patient_id,q.id)=(c,p,target) AND q.author_id=actor AND q.closed_at IS NOT NULL) THEN
 INSERT INTO salud_real_private.addenda(centre_id,patient_id,consultation_id,id,author_id,body) VALUES(c,p,target,other,actor,btrim(input->>'text')) ON CONFLICT DO NOTHING;
 SELECT jsonb_build_object('id',a.id) INTO result FROM salud_real_private.addenda a WHERE (a.centre_id,a.patient_id,a.consultation_id,a.id)=(c,p,target,other) AND a.author_id=actor AND a.body=btrim(input->>'text');
 END IF;
 END IF;
 END IF;
 END IF;
 END IF;
 INSERT INTO salud_real_private.access_audit(centre_id,actor_id,patient_id,action,allowed) VALUES(c,actor,CASE WHEN pat.id IS NOT NULL THEN pat.id WHEN op='register' AND result IS NOT NULL THEN p ELSE NULL END,op,result IS NOT NULL);
 RETURN CASE WHEN result IS NULL THEN jsonb_build_object('ok',false,'error','access_denied_or_conflict') ELSE jsonb_build_object('ok',true,'data',result) END;
END $$;
REVOKE ALL ON FUNCTION salud_real_private.records(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION salud_real_private.records(uuid,uuid,text,jsonb) TO authenticated;
CREATE FUNCTION public.salud_clinical_records(p_centre uuid,p_patient uuid,p_operation text,p_input jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$SELECT salud_real_private.records(p_centre,p_patient,p_operation,p_input)$$;
REVOKE ALL ON FUNCTION public.salud_clinical_records(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.salud_clinical_records(uuid,uuid,text,jsonb) TO authenticated;
