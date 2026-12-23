-- SALUD 1B: CentralBo, synthetic-only Laboratory. Candidate; review before applying.
-- No changes to existing tables, triggers or functions. No clinical/pilot data seeded.
begin;
do $$ begin
  if to_regclass('public.stores') is null or to_regclass('maxinego_internal.salud_appointments_pilot') is null then
    raise exception 'CentralBo Salud 1A required';
  end if;
  if not exists (select 1 from public.stores
    where id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid
      and status::text='inactivo' and store_type::text='servicios') then
    raise exception 'Inactive Salud Laboratory required';
  end if;
end $$;
create schema salud_private;
revoke all on schema salud_private from public, anon, authenticated, service_role;
grant usage on schema salud_private to authenticated;

create table salud_private.centres (
  id uuid primary key references public.stores(id), label text not null,
  check(id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12'::uuid)
);
create table salud_private.members (
  centre_id uuid not null references salud_private.centres,
  user_id uuid not null references auth.users(id),
  role text not null check(role in ('professional','reception')),
  active boolean not null default true,
  specialty text,
  check ((role='professional' and specialty is not null and specialty in ('nut','den')) or (role='reception' and specialty is null)),
  primary key(centre_id,user_id)
);
-- The appointment bridge is privileged, never a client import. PILOT fixtures only.
create table salud_private.attended_intake (
  centre_id uuid not null references salud_private.centres,
  intake_id uuid not null,
  professional_id uuid not null,
  demo_code text not null check(demo_code ~ '^SAL-DEMO-[0-9]{3}$'),
  primary key(centre_id,intake_id),
  unique(centre_id,demo_code),
  foreign key(centre_id,professional_id) references salud_private.members,
  foreign key(centre_id,intake_id) references maxinego_internal.salud_appointments_pilot(tenant_id,id)
);
create table salud_private.patients (
  centre_id uuid not null references salud_private.centres,
  id uuid not null default gen_random_uuid(),
  intake_id uuid not null,
  code text not null,
  owner_id uuid not null,
  verified_at timestamptz,
  verified_by uuid,
  consent_at timestamptz,
  consent_by uuid,
  consent_version text,
  created_at timestamptz not null default now(),
  primary key(centre_id,id),
  unique(centre_id,intake_id),
  unique(centre_id,code),
  foreign key(centre_id,intake_id) references salud_private.attended_intake,
  foreign key(centre_id,owner_id) references salud_private.members,
  foreign key(centre_id,verified_by) references salud_private.members,
  foreign key(centre_id,consent_by) references salud_private.members
);
create table salud_private.consultations (
  centre_id uuid not null,
  patient_id uuid not null,
  id uuid not null default gen_random_uuid(),
  author_id uuid not null,
  body jsonb not null,
  revision integer not null default 1 check (revision>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  primary key(centre_id,patient_id,id),
  foreign key(centre_id,patient_id) references salud_private.patients,
  foreign key(centre_id,author_id) references salud_private.members
);
create table salud_private.addenda (
  centre_id uuid not null,
  patient_id uuid not null,
  consultation_id uuid not null,
  id uuid default gen_random_uuid(),
  author_id uuid not null,
  body text not null,
  created_at timestamptz not null default now(),
  primary key(centre_id,patient_id,id),
  foreign key(centre_id,patient_id,consultation_id) references salud_private.consultations,
  foreign key(centre_id,author_id) references salud_private.members
);
create table salud_private.referrals (
  centre_id uuid not null,
  patient_id uuid not null,
  id uuid not null default gen_random_uuid(),
  issuer_id uuid not null,
  recipient_id uuid not null,
  purpose text not null,
  granted_at timestamptz not null,
  expires_at timestamptz not null,
  consent_version text not null,
  revoked_at timestamptz,
  revoked_by uuid,
  -- Snapshot includes only closed selected entries and existing addenda.
  snapshot jsonb not null,
  primary key(centre_id,patient_id,id),
  foreign key(centre_id,patient_id) references salud_private.patients,
  foreign key(centre_id,issuer_id) references salud_private.members,
  foreign key(centre_id,recipient_id) references salud_private.members,
  foreign key(centre_id,revoked_by) references salud_private.members,
  check(issuer_id<>recipient_id and expires_at>granted_at)
);
create table salud_private.copy_requests (
  centre_id uuid not null,
  patient_id uuid not null,
  id uuid not null default gen_random_uuid(),
  requester_id uuid not null,
  requested_at timestamptz not null default now(),
  prepared_by uuid,
  prepared_at timestamptz,
  snapshot jsonb,
  delivered_by uuid,
  delivered_at timestamptz,
  primary key(centre_id,patient_id,id),
  foreign key(centre_id,patient_id) references salud_private.patients,
  foreign key(centre_id,requester_id) references salud_private.members,
  foreign key(centre_id,prepared_by) references salud_private.members,
  foreign key(centre_id,delivered_by) references salud_private.members
);
create unique index copy_pending on salud_private.copy_requests(centre_id,patient_id) where delivered_at is null;
create table salud_private.audit (
  id bigint generated always as identity primary key,
  centre_id uuid,
  patient_id uuid,
  actor_id uuid,
  action text not null,
  allowed boolean not null,
  created_at timestamptz not null default clock_timestamp()
);
create index patients_owner on salud_private.patients(centre_id,owner_id);
create index referrals_receiver on salud_private.referrals(centre_id,recipient_id,expires_at) where revoked_at is null;
create index audit_patient on salud_private.audit(centre_id,patient_id,id desc);

-- No direct data-plane privileges; RLS denies even accidental access to ordinary roles.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname='salud_private' loop
    execute format('alter table salud_private.%I enable row level security',t.tablename);
  end loop;
end $$;
revoke all on all tables in schema salud_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema salud_private from public, anon, authenticated, service_role;

-- Defense in depth: closed consultations, additions and access log cannot be rewritten.
create function salud_private.immutable() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_table_name='consultations' then
    if tg_op='DELETE' then raise exception 'Clinical entries cannot be deleted'; end if;
    if old.closed_at is not null then raise exception 'Closed consultation is immutable'; end if;
    return new;
  end if;
  raise exception 'Append-only record';
end $$;
create trigger consultations_immutable before update or delete on salud_private.consultations
for each row execute function salud_private.immutable();
create trigger addenda_immutable before update or delete on salud_private.addenda
for each row execute function salud_private.immutable();
create trigger audit_immutable before update or delete on salud_private.audit
for each row execute function salud_private.immutable();

-- Fixed synthetic-only inputs. No real name, diagnosis, phone, or medical note accepted.
create function salud_private.demo_body(p jsonb,specialty text) returns boolean
language sql immutable set search_path='' as $$
  select case when jsonb_typeof(p)='object' then p ?& array['reason','background','assessment','plan','specialty','detail']
    and (select count(*)=6 from jsonb_object_keys(p))
    and p->>'specialty'=specialty
    and ((specialty='nut' and p->>'detail' in ('Antropometría simulada','Seguimiento alimentario de ejemplo'))
      or (specialty='den' and p->>'detail' in ('Odontograma de ejemplo','Seguimiento dental simulado')))
    and coalesce(p->>'reason','') in ('Consulta de ejemplo','Control de ejemplo')
    and coalesce(p->>'background','') in ('Antecedente simulado','Sin antecedente simulado')
    and coalesce(p->>'assessment','') in ('Valoración de ejemplo','Seguimiento de ejemplo')
    and coalesce(p->>'plan','') in ('Plan simulado','Control simulado') else false end
$$;

-- Return only closed entries plus their immutable amendments, preserving full author/date metadata.
create function salud_private.closed_snapshot(c uuid,p uuid,selected uuid[] default null)
returns jsonb language sql stable set search_path='' as $$
select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'author_id',q.author_id,'closed_at',q.closed_at,
 'body',q.body,'addenda',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'author_id',a.author_id,
 'body',a.body,'created_at',a.created_at) order by a.created_at,a.id) from salud_private.addenda a
 where (a.centre_id,a.patient_id,a.consultation_id)=(q.centre_id,q.patient_id,q.id)),'[]'::jsonb))
 order by q.closed_at,q.id),'[]'::jsonb)
from salud_private.consultations q
where q.centre_id=c and q.patient_id=p and q.closed_at is not null
  and (selected is null or q.id=any(selected))
$$;

-- Only trusted authorization claims + persisted membership; no user-supplied role or actor.
-- The invoker endpoint calls this private definer; its statements are deliberately static.
create function salud_private.run(c uuid, p uuid, operation text, input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); claims jsonb:=auth.jwt(); r text; spec text; owner boolean:=false;
  pat salud_private.patients%rowtype; q salud_private.consultations%rowtype;
  intake salud_private.attended_intake%rowtype; ref salud_private.referrals%rowtype;
  cp salud_private.copy_requests%rowtype; target uuid; recipient uuid; ids uuid[]; result jsonb;
  stamp timestamptz; op text:=operation;
begin
  -- Reject anonymous/weak/dead sessions and inactive membership. Session is matched to auth.uid.
  if actor is null or claims->>'aal' is distinct from 'aal2'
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
  -- Work only on known action names; never log free input.
  if op is null or not (op=any(array['register','list','verify_identity','record_consent','open',
   'create_draft','save_draft','close','addendum','refer','revoke','referrals','request_copy',
   'prepare_copy','read_copy','deliver_copy','copy_status','audit']))
  then op:='unknown'; end if;

  if jsonb_typeof(input) is distinct from 'object' or octet_length(input::text)>16000 then
    result:=null;
  elsif op='list' then
    select coalesce(jsonb_agg(x),'[]'::jsonb) into result from (
      select t.id,t.code,t.owner_id,t.verified_at,
        case when t.owner_id=actor then t.consent_at end consent_at,
        case when t.owner_id=actor then 'owner' when r='reception' then 'reception' else 'referral' end access
      from salud_private.patients t where t.centre_id=c and
      (r='reception' or t.owner_id=actor or (t.verified_at is not null and t.consent_at is not null and exists(
        select 1 from salud_private.referrals f join salud_private.members m on (m.centre_id,m.user_id)=(f.centre_id,f.issuer_id)
        where (f.centre_id,f.patient_id)=(t.centre_id,t.id) and f.recipient_id=actor and f.revoked_at is null
          and f.expires_at>clock_timestamp() and f.issuer_id=t.owner_id and m.active and m.role='professional')))
      order by t.created_at desc limit 250
    ) x;
  elsif op='register' and r='reception' and p is not null then
    select * into intake from salud_private.attended_intake i where i.centre_id=c and i.intake_id=p;
    if found and exists(select 1 from salud_private.members m
      join maxinego_internal.salud_appointments_pilot a on a.tenant_id=m.centre_id and a.id=intake.intake_id
      where m.centre_id=c and m.user_id=intake.professional_id and m.active and m.role='professional'
      and a.status='attended' and a.identity_verified and a.specialty in ('nut','den') and a.specialty=m.specialty) then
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
    values(c,case when op='register' and result is not null then (result->>'id')::uuid when op in ('register','list') then null else p end,actor,op,result is not null);
  if result is null then return jsonb_build_object('ok',false,'error','access_denied_or_invalid'); end if;
  return jsonb_build_object('ok',true,'data',result);
exception when invalid_text_representation or not_null_violation or check_violation or numeric_value_out_of_range or invalid_parameter_value then
  -- The exception subtransaction rolls back any partial data mutation. Never log payloads.
  insert into salud_private.audit(centre_id,patient_id,actor_id,action,allowed)
    values(c,p,actor,coalesce(op,'unknown'),false);
  return jsonb_build_object('ok',false,'error','access_denied_or_invalid');
end $$;

revoke all on all functions in schema salud_private from public, anon, authenticated, service_role;
grant execute on function salud_private.run(uuid,uuid,text,jsonb) to authenticated;
create function public.salud_1b_pilot(centre_id uuid,patient_id uuid,operation text,input jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select salud_private.run(centre_id,patient_id,operation,input)
$$;
revoke all on function public.salud_1b_pilot(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.salud_1b_pilot(uuid,uuid,text,jsonb) to authenticated;
commit;
