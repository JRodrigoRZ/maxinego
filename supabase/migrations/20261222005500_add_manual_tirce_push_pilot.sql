-- Add a manual-only Tirce pilot without attaching triggers to Tirce orders/citas.
set local lock_timeout = '2s';

do $$
declare lab_id uuid; tirce_id uuid;
begin
  select id into lab_id from public.stores where slug = 'laboratorio-push-dic26' and status = 'inactivo';
  select id into tirce_id from public.stores where slug = 'tirce' and status in ('activo','prueba');
  if lab_id is null or tirce_id is null or lab_id = tirce_id then
    raise exception 'Expected inactive laboratory and active Tirce';
  end if;
  alter table public.panel_push_subscriptions drop constraint panel_push_pilot_only;
  execute format('alter table public.panel_push_subscriptions add constraint panel_push_named_pilots_only
    check (tenant_id in (%L::uuid, %L::uuid))', lab_id, tirce_id);
end;
$$;

create function public.guard_tirce_push_subscription() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.stores t where t.id = new.tenant_id and t.slug = 'tirce')
     and not exists (select 1 from public.store_users m where (m.tenant_id,m.user_id) = (new.member_tenant_id,new.user_id)
       and m.role = 'superadmin' and m.is_active) then
    raise exception 'The Tirce pilot requires an active global administrator membership';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_tirce_push_subscription() from public, anon, authenticated;
create trigger guard_tirce_push_subscription before insert or update of tenant_id,member_tenant_id,user_id
on public.panel_push_subscriptions for each row execute function public.guard_tirce_push_subscription();
