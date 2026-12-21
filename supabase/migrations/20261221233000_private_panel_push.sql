-- Only the approved inactive synthetic tenant can write to the Web Push queue.
-- Use a short lock timeout so an active checkout is not kept waiting by the DDL.
set local lock_timeout = '2s';

create table public.panel_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  endpoint text not null,
  p256dh text not null,
  auth_secret text not null,
  unique (tenant_id, user_id, endpoint),
  foreign key (tenant_id, user_id) references public.store_users (tenant_id, user_id) on delete cascade
);

create table public.panel_push_jobs (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.panel_push_subscriptions on delete cascade,
  kind text not null check (kind in ('order','appointment')),
  event_id uuid not null,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  unique (subscription_id, kind, event_id)
);
create index panel_push_jobs_ready on public.panel_push_jobs (available_at);
alter table public.panel_push_subscriptions enable row level security;
alter table public.panel_push_jobs enable row level security;
revoke all on public.panel_push_subscriptions, public.panel_push_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.panel_push_subscriptions, public.panel_push_jobs to service_role;

create function public.queue_panel_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.panel_push_jobs (subscription_id, kind, event_id)
    select s.id, TG_ARGV[0], new.id
    from public.panel_push_subscriptions s
    join public.store_users m using (tenant_id, user_id)
    where s.tenant_id = new.tenant_id and m.is_active and m.role in ('admin', 'staff')
    on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.queue_panel_push() from public, anon, authenticated;
-- Lease each row before sending. Expired events and exhausted retries are dropped.
create function public.claim_panel_push() returns table(id uuid, subscription_id uuid, kind text, attempts integer)
language plpgsql set search_path = '' as $$
begin
  delete from public.panel_push_jobs j where j.created_at < now() - interval '15 minutes'
    or (j.attempts >= 3 and j.available_at <= now());
  return query
    with ready as (
      select j.id from public.panel_push_jobs j where j.available_at <= now()
      order by j.available_at, j.id limit 30 for update skip locked
    )
    update public.panel_push_jobs j set attempts = j.attempts + 1,
      available_at = now() + interval '2 minutes'
    from ready where j.id = ready.id returning j.id, j.subscription_id, j.kind, j.attempts;
end;
$$;
revoke all on function public.claim_panel_push() from public, anon, authenticated;
grant execute on function public.claim_panel_push() to service_role;

-- Re-enabling a staff membership must not resurrect an old device opt-in.
create function public.clear_revoked_panel_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.panel_push_subscriptions where tenant_id = old.tenant_id and user_id = old.user_id;
  return new;
end;
$$;
revoke all on function public.clear_revoked_panel_push() from public, anon, authenticated;
-- Resolve once at installation; the actual predicates use a literal tenant ID
-- and never call the queue function for other tenants.
do $$
declare pilot_id uuid;
begin
  select id into pilot_id from public.stores where slug = 'laboratorio-push-dic26' and status = 'inactivo';
  if pilot_id is null then raise exception 'Expected inactive Web Push pilot store not found'; end if;
  execute format('alter table public.panel_push_subscriptions add constraint panel_push_pilot_only check (tenant_id = %L::uuid)', pilot_id);
  execute format('create trigger queue_order_panel_push after insert on public.orders for each row
    when (new.tenant_id = %L::uuid) execute function public.queue_panel_push(''order'')', pilot_id);
  execute format('create trigger queue_appointment_panel_push after insert on public.appointments for each row
    when (new.tenant_id = %L::uuid and new.status = ''pending'') execute function public.queue_panel_push(''appointment'')', pilot_id);
  execute format('create trigger clear_revoked_panel_push after update of is_active on public.store_users for each row
    when (old.tenant_id = %L::uuid and old.is_active is true and new.is_active is not true)
    execute function public.clear_revoked_panel_push()', pilot_id);
end;
$$;
