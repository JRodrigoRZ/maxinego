-- Preserve the pilot's destination tenant check. Track the existing role that
-- authorizes each device without granting new store membership.
set local lock_timeout = '2s';

alter table public.panel_push_subscriptions add column member_tenant_id uuid;
update public.panel_push_subscriptions set member_tenant_id = tenant_id;
alter table public.panel_push_subscriptions alter column member_tenant_id set not null;
alter table public.panel_push_subscriptions
  drop constraint panel_push_subscriptions_tenant_id_user_id_fkey,
  add constraint panel_push_membership_fkey
    foreign key (member_tenant_id, user_id) references public.store_users(tenant_id, user_id) on delete cascade;
create index panel_push_membership_idx on public.panel_push_subscriptions(member_tenant_id, user_id);

create or replace function public.queue_panel_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.panel_push_jobs (subscription_id, kind, event_id)
    select s.id, TG_ARGV[0], new.id
    from public.panel_push_subscriptions s
    join public.store_users m on (m.tenant_id, m.user_id) = (s.member_tenant_id, s.user_id)
    where s.tenant_id = new.tenant_id and m.is_active
      and (m.role = 'superadmin' or (s.member_tenant_id = s.tenant_id and m.role in ('admin','staff')))
    on conflict do nothing;
  return new;
end;
$$;

create or replace function public.clear_revoked_panel_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.panel_push_subscriptions where member_tenant_id = old.tenant_id and user_id = old.user_id;
  return new;
end;
$$;

-- Updating a role or revoking its access drops the opt-in, even if the role
-- belongs to the authorized global account outside the pilot tenant.
drop trigger clear_revoked_panel_push on public.store_users;
create trigger clear_revoked_panel_push after update of is_active, role on public.store_users
for each row when ((old.is_active is true and new.is_active is not true) or (old.role is distinct from new.role))
execute function public.clear_revoked_panel_push();
