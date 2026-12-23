-- SALUD 1C — candidate only. No production changes until explicit approval.
-- Same CentralBo, inactive Lab; no new accounts, data imports or public RPC.
begin;
set local lock_timeout='4s';
do $$ begin
  if not exists(select 1 from public.stores where id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12' and status::text='inactivo' and store_type::text='servicios')
    or not exists(select 1 from salud_private.centres where id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12')
  then raise exception 'Inactive Salud Laboratory required'; end if;
  if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='salud_private' and p.proname='run'
      and pg_get_function_identity_arguments(p.oid)='c uuid, p uuid, operation text, input jsonb'
      and p.prosecdef and md5(p.prosrc)='31acaa1a69d7f3deab52b00bb7c7b9ca')
  then raise exception 'Salud 1B RPC drift; review before applying'; end if;
end $$;
create table salud_private.pilot_protection (
 centre_id uuid primary key references salud_private.centres(id)
   check(centre_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid),
 locked boolean not null default false,
 reason text not null default 'pilot_ready'
   check(reason in ('pilot_ready','maintenance','security_incident','recovery_review','review_complete')),
 changed_at timestamptz not null default clock_timestamp(),
 check ((locked and reason in ('maintenance','security_incident','recovery_review'))
        or (not locked and reason in ('pilot_ready','review_complete')))
);
create table salud_private.pilot_control_events (
 id bigint generated always as identity primary key,
 centre_id uuid not null references salud_private.centres(id),
 locked boolean not null,
 reason text not null,
 changed_at timestamptz not null default clock_timestamp(),
 database_role text not null
);
alter table salud_private.pilot_protection enable row level security;
alter table salud_private.pilot_control_events enable row level security;
revoke all on table salud_private.pilot_protection,salud_private.pilot_control_events from public,anon,authenticated,service_role;
revoke all on sequence salud_private.pilot_control_events_id_seq from public,anon,authenticated,service_role;
create function salud_private.control_event() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Protection row cannot be deleted'; end if;
 if tg_op='UPDATE' and new.centre_id is distinct from old.centre_id then raise exception 'Centre immutable'; end if;
 if tg_op='INSERT' or new.locked is distinct from old.locked or new.reason is distinct from old.reason then
   new.changed_at:=clock_timestamp();
   insert into salud_private.pilot_control_events(centre_id,locked,reason,changed_at,database_role)
       values(new.centre_id,new.locked,new.reason,new.changed_at,session_user::text);
 else
   new.changed_at:=old.changed_at;
 end if;
 return new;
end $$;
revoke all on function salud_private.control_event() from public,anon,authenticated,service_role;
create trigger pilot_protection_event before insert or update or delete on salud_private.pilot_protection
  for each row execute function salud_private.control_event();
create trigger pilot_control_events_immutable before update or delete on salud_private.pilot_control_events
  for each row execute function salud_private.immutable();
insert into salud_private.pilot_protection(centre_id) values('87ca8cfb-2597-4cd3-9bd2-b75530c2ca12');
-- Keep existing pilot open for fictitious data only. No real release.
create or replace function salud_private.run(c uuid, p uuid, operation text, input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); claims jsonb:=auth.jwt(); r text; spec text; owner boolean:=false;
  pat salud_private.patients%rowtype; q salud_private.consultations%rowtype;
  intake salud_private.attended_intake%rowtype; ref salud_private.referrals%rowtype;
  cp salud_private.copy_requests%rowtype; target uuid; recipient uuid; ids uuid[]; result jsonb;
  stamp timestamptz; op text:=operation;
begin
  -- Reject anonymous/weak/dead sessions and inactive membership. Session is matched to auth.uid.
  if actor is null or (claims->>'aal' is distinct from 'aal2' and not coalesce(op='profile' and claims->>'aal'='aal1',false))
    or not coalesce(claims->>'session_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)
    or not exists(select 1 from auth.users u where u.id=actor and u.is_anonymous is false
                      and (u.banned_until is null or u.banned_until<=now()))
  then return jsonb_build_object('ok',false,'error','access_denied'); end if;
  if not exists(select 1 from auth.sessions s where s.id=(claims->>'session_id')::uuid
    and s.user_id=actor and (s.not_after is null or s.not_after>now()))
  then return jsonb_build_object('ok',false,'error','access_denied'); end if;

  -- No commercial SuperAdmin bypass; the hard gate is evaluated on every request.
  if c is distinct from '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid then
    return jsonb_build_object('ok',false,'error','access_denied'); end if;
  perform 1 from public.stores s where s.id=c and s.status::text='inactivo' and s.store_type::text='servicios' for share;
  if not found then return jsonb_build_object('ok',false,'error','access_denied'); end if;
  select m.role,m.specialty into r,spec from salud_private.members m
   where m.centre_id=c and m.user_id=actor and m.active for share;
  if r is null then return jsonb_build_object('ok',false,'error','access_denied'); end if;

  -- Emergency freeze: serialized with every clinical access; a missing row denies access.
  perform 1 from salud_private.pilot_protection g
    where g.centre_id=c and g.locked=false for share;
  if not found then
    insert into salud_private.audit(centre_id,patient_id,actor_id,action,allowed)
      values(c,null,actor,'pilot_locked',false);
    return jsonb_build_object('ok',false,'error','access_denied');
  end if;

  -- Work only on known action names; never log free input.
  if op is null or not (op=any(array['profile','intakes','directory','register','list','verify_identity','record_consent','open',
   'create_draft','save_draft','close','addendum','refer','revoke','referrals','request_copy',
   'prepare_copy','read_copy','deliver_copy','copy_status','audit']))
  then op:='unknown'; end if;

  if jsonb_typeof(input) is distinct from 'object' or octet_length(input::text)>16000 then
    result:=null;
  elsif op='profile' then
    result:=jsonb_build_object('user_id',actor,'role',r,'specialty',spec,'aal',claims->>'aal');
  elsif op='directory' and r='professional' then
    select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'specialty',m.specialty) order by m.specialty,m.user_id),'[]'::jsonb)
    into result from salud_private.members m join auth.users u on u.id=m.user_id
    where m.centre_id=c and m.active and m.role='professional' and m.user_id<>actor and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=now());
  elsif op='intakes' and r='reception' then
    select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'code','SAL-DEMO-'||lpad(a.patient_no::text,3,'0'),
      'specialty',a.specialty,'date',a.date) order by a.date,a.id),'[]'::jsonb) into result
    from maxinego_internal.salud_appointments_pilot a
    where a.tenant_id=c and a.status='attended' and a.identity_verified and a.patient_no between 1 and 999
      and a.specialty in ('nut','den','med','est')
      and not exists(select 1 from salud_private.patients t where t.centre_id=c and t.intake_id=a.id)
      and not exists(select 1 from salud_private.attended_intake i join salud_private.members m on (m.centre_id,m.user_id)=(i.centre_id,i.professional_id)
        where i.centre_id=c and i.intake_id=a.id and (m.specialty is distinct from a.specialty or not m.active or m.role<>'professional'))
      and 1=(select count(*) from salud_private.members m join auth.users u on u.id=m.user_id
        where m.centre_id=c and m.role='professional' and m.active and m.specialty=a.specialty and not u.is_anonymous
          and (u.banned_until is null or u.banned_until<=now()));
  elsif op='list' then
    select coalesce(jsonb_agg(x),'[]'::jsonb) into result from (
      select t.id,t.code,t.owner_id,t.verified_at,owner_member.specialty,
        case when t.owner_id=actor then t.consent_at end consent_at,
        case when t.owner_id=actor then 'owner' when r='reception' then 'reception' else 'referral' end access
      from salud_private.patients t join salud_private.members owner_member on (owner_member.centre_id,owner_member.user_id)=(t.centre_id,t.owner_id) where t.centre_id=c and
      (r='reception' or t.owner_id=actor or (t.verified_at is not null and t.consent_at is not null and exists(
        select 1 from salud_private.referrals f join salud_private.members m on (m.centre_id,m.user_id)=(f.centre_id,f.issuer_id)
        where (f.centre_id,f.patient_id)=(t.centre_id,t.id) and f.recipient_id=actor and f.revoked_at is null
          and f.expires_at>clock_timestamp() and f.issuer_id=t.owner_id and m.active and m.role='professional')))
      order by t.created_at desc limit 250
    ) x;
  elsif op='register' and r='reception' and p is not null then
    -- No clinical data imported. Bind one attended synthetic appointment to exactly one eligible member.
    insert into salud_private.attended_intake(centre_id,intake_id,professional_id,demo_code)
    select c,a.id,(array_agg(m.user_id order by m.user_id))[1],'SAL-DEMO-'||lpad(a.patient_no::text,3,'0')
    from maxinego_internal.salud_appointments_pilot a join salud_private.members m
      on m.centre_id=a.tenant_id and m.specialty=a.specialty and m.role='professional' and m.active
    join auth.users u on u.id=m.user_id and not u.is_anonymous and (u.banned_until is null or u.banned_until<=now())
    where a.tenant_id=c and a.id=p and a.status='attended' and a.identity_verified
      and a.patient_no between 1 and 999 and a.specialty in ('nut','den','med','est')
    group by a.id,a.patient_no having count(*)=1
    on conflict(centre_id,intake_id) do nothing;
    select * into intake from salud_private.attended_intake i where i.centre_id=c and i.intake_id=p;
    if found and exists(select 1 from salud_private.members m
      join maxinego_internal.salud_appointments_pilot a on a.tenant_id=m.centre_id and a.id=intake.intake_id
      where m.centre_id=c and m.user_id=intake.professional_id and m.active and m.role='professional'
      and a.status='attended' and a.identity_verified and a.specialty in ('nut','den','med','est') and a.specialty=m.specialty) then
      insert into salud_private.patients(centre_id,intake_id,code,owner_id)
      values(c,intake.intake_id,intake.demo_code,intake.professional_id)
      on conflict(centre_id,intake_id) do nothing;
      select jsonb_build_object('id',t.id,'code',t.code) into result from salud_private.patients t
       where t.centre_id=c and t.intake_id=p;
    end if;
  else
    -- Serializes consent, clinical mutation, grant/revoke and copy per patient.
    select * into pat from salud_private.patients t where t.centre_id=c and t.id=p for update;
    if found then
      owner:=r='professional' and pat.owner_id=actor;
      if op='verify_identity' and r='reception' and input->>'evidence'='presential_demo' then
        update salud_private.patients set verified_at=clock_timestamp(),verified_by=actor
        where centre_id=c and id=p and verified_at is null;
        result:=jsonb_build_object('verified',true);
      elsif op='record_consent' and owner and pat.verified_at is not null and
         input->>'version'='SALUD-DEMO-1' and input->'accepted'='true'::jsonb then
        update salud_private.patients set consent_at=clock_timestamp(),consent_by=actor,consent_version='SALUD-DEMO-1'
        where centre_id=c and id=p and consent_at is null;
        result:=jsonb_build_object('consent',true);
      elsif op='copy_status' and (r='reception' or owner) then
        select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'requested_at',x.requested_at,
          'prepared_at',x.prepared_at,'delivered_at',x.delivered_at) order by x.requested_at desc),'[]'::jsonb)
          into result from salud_private.copy_requests x where x.centre_id=c and x.patient_id=p;
      elsif op='request_copy' and (r='reception' or owner) and pat.verified_at is not null and input->>'evidence'='presential_demo' then
        insert into salud_private.copy_requests(centre_id,patient_id,requester_id) values(c,p,actor)
        on conflict(centre_id,patient_id) where delivered_at is null do nothing;
        select jsonb_build_object('id',x.id) into result from salud_private.copy_requests x
          where x.centre_id=c and x.patient_id=p and x.delivered_at is null;
      elsif op='deliver_copy' and r='reception' and pat.verified_at is not null and input->>'evidence'='presential_demo' then
        target:=(input->>'id')::uuid;
        update salud_private.copy_requests set delivered_by=actor,delivered_at=clock_timestamp()
        where centre_id=c and patient_id=p and id=target and prepared_at is not null and delivered_at is null
        returning * into cp;
        if found then result:=jsonb_build_object('id',cp.id,'delivered_at',cp.delivered_at); end if;
      elsif pat.verified_at is not null and pat.consent_at is not null and r='professional' then
        if op='open' then
          if owner then
            select jsonb_build_object('access','owner','patient',jsonb_build_object('id',pat.id,'code',pat.code),
              'closed',salud_private.closed_snapshot(c,p),
              'drafts',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'author_id',t.author_id,'body',t.body,
                'revision',t.revision,'updated_at',t.updated_at) order by t.created_at)
              from salud_private.consultations t where t.centre_id=c and t.patient_id=p and t.closed_at is null
                and t.author_id=actor),'[]'::jsonb)) into result;
          else
            select jsonb_build_object('access','referral','patient',jsonb_build_object('id',pat.id,'code',pat.code),
              'grants',jsonb_agg(jsonb_build_object('id',f.id,'expires_at',f.expires_at,'entries',f.snapshot) order by f.granted_at))
              into result from salud_private.referrals f join salud_private.members m
              on (m.centre_id,m.user_id)=(f.centre_id,f.issuer_id)
              where f.centre_id=c and f.patient_id=p and f.recipient_id=actor and f.issuer_id=pat.owner_id
                and f.revoked_at is null and f.expires_at>clock_timestamp() and m.active and m.role='professional';
            if result->'grants'='null'::jsonb then result:=null; end if;
          end if;
        elsif owner then
          if op='create_draft' and salud_private.demo_body(input->'body',spec) then
            -- Client UUID is an idempotency key scoped to this patient.
            target:=(input->>'id')::uuid;
            insert into salud_private.consultations(centre_id,patient_id,id,author_id,body)
            values(c,p,target,actor,input->'body') on conflict do nothing;
            select jsonb_build_object('id',id,'revision',revision,'closed_at',closed_at) into result
             from salud_private.consultations where centre_id=c and patient_id=p and id=target and author_id=actor;
          elsif op in ('save_draft','close') then
            target:=(input->>'id')::uuid;
            if op='save_draft' and salud_private.demo_body(input->'body',spec) then
              update salud_private.consultations set body=input->'body',revision=revision+1,updated_at=clock_timestamp()
              where centre_id=c and patient_id=p and id=target and author_id=actor and closed_at is null
                and revision=(input->>'revision')::integer returning * into q;
            elsif op='close' then
              update salud_private.consultations set closed_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp()
              where centre_id=c and patient_id=p and id=target and author_id=actor and closed_at is null
                and revision=(input->>'revision')::integer returning * into q;
            end if;
            if q.id is not null then result:=jsonb_build_object('id',q.id,'revision',q.revision,'closed_at',q.closed_at); end if;
          elsif op='addendum' and input->>'body' in ('Aclaración ficticia','Seguimiento ficticio') then
            target:=(input->>'consultation_id')::uuid;
            if exists(select 1 from salud_private.consultations t where t.centre_id=c and t.patient_id=p and t.id=target
              and t.closed_at is not null and t.author_id=actor) then
              insert into salud_private.addenda(centre_id,patient_id,consultation_id,id,author_id,body)
              values(c,p,target,(input->>'id')::uuid,actor,input->>'body') on conflict do nothing;
              select jsonb_build_object('id',a.id) into result from salud_private.addenda a where a.centre_id=c and a.patient_id=p
                and a.id=(input->>'id')::uuid and a.consultation_id=target and a.author_id=actor;
            end if;
          elsif op='refer' and input->'consent'='true'::jsonb and input->>'consent_version'='DERIVACION-DEMO-1'
            and input->>'purpose' in ('Segunda opinión de ejemplo','Interconsulta ficticia')
            and input->>'duration' in ('24h','7d') and jsonb_typeof(input->'consultations')='array' then
            recipient:=(input->>'recipient_id')::uuid;
            select array_agg(distinct x::uuid) into ids from jsonb_array_elements_text(input->'consultations') x;
            if recipient<>actor and cardinality(ids) between 1 and 50 and
              exists(select 1 from salud_private.members m where m.centre_id=c and m.user_id=recipient and m.active and m.role='professional')
              and (select count(*) from salud_private.consultations t where t.centre_id=c and t.patient_id=p and t.closed_at is not null
                and t.id=any(ids))=cardinality(ids) then
                stamp:=clock_timestamp();
                insert into salud_private.referrals(centre_id,patient_id,id,issuer_id,recipient_id,purpose,granted_at,expires_at,consent_version,snapshot)
                values(c,p,(input->>'id')::uuid,actor,recipient,input->>'purpose',stamp,
                  stamp+case input->>'duration' when '24h' then interval '24 hours' else interval '7 days' end,
                  'DERIVACION-DEMO-1',salud_private.closed_snapshot(c,p,ids))
                on conflict do nothing returning * into ref;
                if ref.id is not null then result:=jsonb_build_object('id',ref.id,'expires_at',ref.expires_at); end if;
            end if;
          elsif op='revoke' then
            update salud_private.referrals set revoked_at=clock_timestamp(),revoked_by=actor
              where centre_id=c and patient_id=p and id=(input->>'id')::uuid and issuer_id=actor and revoked_at is null
              returning * into ref;
            if found then result:=jsonb_build_object('id',ref.id,'revoked_at',ref.revoked_at); end if;
          elsif op='referrals' then
            select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'recipient_id',f.recipient_id,'purpose',f.purpose,
              'granted_at',f.granted_at,'expires_at',f.expires_at,'revoked_at',f.revoked_at,'revoked_by',f.revoked_by)
              order by f.granted_at desc),'[]'::jsonb) into result from salud_private.referrals f
              where f.centre_id=c and f.patient_id=p and f.issuer_id=actor;
          elsif op='prepare_copy' then
            update salud_private.copy_requests set prepared_by=actor,prepared_at=clock_timestamp(),
            snapshot=salud_private.closed_snapshot(c,p)
            where centre_id=c and patient_id=p and id=(input->>'id')::uuid and prepared_at is null returning * into cp;
            if found then result:=jsonb_build_object('id',cp.id,'prepared_at',cp.prepared_at); end if;
          elsif op='read_copy' then
            select jsonb_build_object('id',x.id,'prepared_at',x.prepared_at,'entries',x.snapshot) into result
              from salud_private.copy_requests x where x.centre_id=c and x.patient_id=p and x.id=(input->>'id')::uuid
                and x.prepared_at is not null;
          elsif op='audit' then
            select coalesce(jsonb_agg(x),'[]'::jsonb) into result from (
              select id,actor_id,action,allowed,created_at from salud_private.audit
              where centre_id=c and patient_id=p order by id desc limit 250
            ) x;
          end if;
        end if;
      end if;
    end if;
  end if;
  insert into salud_private.audit(centre_id,patient_id,actor_id,action,allowed)
    values(c,case when op='register' and result is not null then (result->>'id')::uuid when op in ('profile','directory','intakes','register','list') then null else p end,actor,op,result is not null);
  if result is null then return jsonb_build_object('ok',false,'error','access_denied_or_invalid'); end if;
  return jsonb_build_object('ok',true,'data',result);
exception when invalid_text_representation or not_null_violation or check_violation or numeric_value_out_of_range or invalid_parameter_value then
  -- The exception subtransaction rolls back any partial data mutation. Never log payloads.
  insert into salud_private.audit(centre_id,patient_id,actor_id,action,allowed)
    values(c,p,actor,coalesce(op,'unknown'),false);
  return jsonb_build_object('ok',false,'error','access_denied_or_invalid');
end $$;

revoke all on function salud_private.run(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function salud_private.run(uuid,uuid,text,jsonb) to authenticated;
commit;
