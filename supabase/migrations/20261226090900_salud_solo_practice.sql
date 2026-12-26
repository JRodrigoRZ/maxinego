-- Unipersonal practice, without unlocking the clinical data plane or creating accounts.
SET LOCAL lock_timeout='4s';
ALTER TABLE salud_real_private.centres ADD COLUMN solo_practice boolean NOT NULL DEFAULT false;
-- Scope the chosen mode exclusively to the already prepared, still locked Tirce site.
DO $$ BEGIN
UPDATE salud_real_private.centres g SET solo_practice=true
WHERE g.centre_id='9e371582-a1a4-4bcf-bc8a-f389906c51a8' AND g.locked
AND EXISTS(SELECT 1 FROM public.stores s WHERE s.id=g.centre_id AND s.slug='tirce' AND s.store_type::text='salud' AND s.status::text='activo')
AND NOT EXISTS(SELECT 1 FROM salud_real_private.staff m WHERE m.centre_id=g.centre_id)
AND NOT EXISTS(SELECT 1 FROM salud_real_private.patients p WHERE p.centre_id=g.centre_id);
IF NOT FOUND THEN RAISE EXCEPTION 'Tirce no está preparada, bloqueada y sin personal ni pacientes' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION salud_real_private.solo_staff_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE solo boolean;
BEGIN
 SELECT g.solo_practice INTO solo FROM salud_real_private.centres g WHERE g.centre_id=NEW.centre_id FOR UPDATE;
 IF solo AND (NEW.role<>'professional' OR (NEW.active AND EXISTS(SELECT 1 FROM salud_real_private.staff m WHERE m.centre_id=NEW.centre_id AND m.active AND m.user_id<>NEW.user_id)))
 THEN RAISE EXCEPTION 'Consulta unipersonal admite un solo profesional activo' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION salud_real_private.solo_staff_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER real_solo_staff_guard BEFORE INSERT OR UPDATE ON salud_real_private.staff FOR EACH ROW EXECUTE FUNCTION salud_real_private.solo_staff_guard();

CREATE OR REPLACE FUNCTION salud_real_private.records(c uuid,p uuid,op text,input jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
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
 IF op='profile' THEN result:=jsonb_build_object('user_id',actor,'role',member.role,'specialty',member.specialty,'privacy_version',cfg.privacy_version,'solo_practice',cfg.solo_practice AND member.role='professional');
 ELSIF op='directory' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'professional_id',m.professional_id,'name',f.name,'specialty',m.specialty) ORDER BY f.name),'[]'::jsonb)
 INTO result FROM salud_real_private.staff m JOIN public.professionals f ON f.tenant_id=m.centre_id AND f.id=m.professional_id AND f.is_active
 WHERE m.centre_id=c AND m.role='professional' AND m.active AND m.user_id<>actor;
 ELSIF op='intakes' AND (member.role='reception' OR (cfg.solo_practice AND member.role='professional')) THEN
 SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO result FROM (SELECT a.id,a.customer_name,a.date,a.start_time,m.user_id AS owner_id FROM public.appointments a JOIN salud_real_private.staff m ON m.centre_id=a.tenant_id AND m.professional_id=a.professional_id AND m.active AND m.role='professional' WHERE a.tenant_id=c AND (member.role='reception' OR m.user_id=actor) AND a.status='confirmed' AND a.health_consent_version='SALUD-AGENDA-1' AND NOT EXISTS(SELECT 1 FROM salud_real_private.visits v WHERE v.appointment_id=a.id) ORDER BY a.date DESC,a.start_time LIMIT 100)x;
 ELSIF op='list' THEN
 SELECT coalesce(jsonb_agg(x),'[]'::jsonb) INTO result FROM (
 SELECT t.id,t.full_name,t.birth_date,t.owner_id,t.verified_at,CASE WHEN t.owner_id=actor THEN t.consent_at END consent_at,CASE WHEN member.role='reception' THEN 'reception' WHEN t.owner_id=actor THEN 'owner' ELSE 'referral' END access
 FROM salud_real_private.patients t WHERE t.centre_id=c AND (member.role='reception' OR t.owner_id=actor OR (t.consent_version=cfg.privacy_version AND EXISTS(SELECT 1 FROM salud_real_private.referrals f JOIN salud_real_private.staff m ON (m.centre_id,m.user_id)=(f.centre_id,f.issuer_id) WHERE f.centre_id=c AND f.patient_id=t.id AND f.recipient_id=actor AND f.issuer_id=t.owner_id AND f.consent_version=cfg.privacy_version AND m.active AND f.revoked_at IS NULL AND f.expires_at>clock_timestamp())))
 AND (length(btrim(coalesce(input->>'query',''))) BETWEEN 0 AND 100)
 AND strpos(lower(t.full_name),lower(btrim(coalesce(input->>'query',''))))>0 ORDER BY t.full_name,t.id LIMIT 100
 ) x;
 ELSIF op='register' AND (member.role='reception' OR (cfg.solo_practice AND member.role='professional')) AND p IS NOT NULL AND input->'identity_verified'='true'::jsonb THEN
 BEGIN other:=(input->>'owner_id')::uuid;birth:=(input->>'birth_date')::date; EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN other:=NULL;END;
 IF other IS NOT NULL AND (member.role='reception' OR other=actor) AND birth BETWEEN DATE '1900-01-01' AND CURRENT_DATE AND length(btrim(input->>'full_name')) BETWEEN 2 AND 160
 AND EXISTS(SELECT 1 FROM salud_real_private.staff m JOIN public.professionals f ON f.id=m.professional_id AND f.tenant_id=m.centre_id
 WHERE m.centre_id=c AND m.user_id=other AND m.role='professional' AND m.active AND f.is_active) THEN
 INSERT INTO salud_real_private.patients(centre_id,id,full_name,birth_date,owner_id,verified_by) VALUES(c,p,btrim(input->>'full_name'),birth,other,actor)
 ON CONFLICT(centre_id,id) DO NOTHING;
 SELECT jsonb_build_object('id',t.id) INTO result FROM salud_real_private.patients t WHERE t.centre_id=c AND t.id=p
 AND t.full_name=btrim(input->>'full_name') AND t.birth_date=birth AND t.owner_id=other;
 END IF;
 ELSE
 SELECT * INTO pat FROM salud_real_private.patients t WHERE t.centre_id=c AND t.id=p FOR UPDATE;
 IF FOUND AND op='link_visit' AND (member.role='reception' OR (cfg.solo_practice AND member.role='professional' AND pat.owner_id=actor)) AND input->'identity_verified'='true'::jsonb THEN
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
  ELSIF FOUND AND op='deliver_copy' AND (member.role='reception' OR (cfg.solo_practice AND member.role='professional' AND pat.owner_id=actor)) AND input->'identity_verified'='true'::jsonb THEN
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
