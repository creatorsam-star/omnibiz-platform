-- Platform administration: private allowlist and a guarded read-only overview.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);
alter table private.platform_admins enable row level security;
revoke all on private.platform_admins from public, anon, authenticated;
grant usage on schema private to postgres, service_role;
create or replace function public.get_platform_admin_overview()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_businesses bigint;
  v_users bigint;
  v_subscriptions bigint;
  v_open_tickets bigint;
  v_paid_invoices bigint;
begin
  if v_uid is null or not exists (select 1 from private.platform_admins pa where pa.user_id = v_uid) then
    raise exception 'Platform administrator access required' using errcode = '42501';
  end if;
  select count(*) into v_businesses from public.businesses;
  select count(*) into v_users from auth.users;
  select count(*) into v_subscriptions from public.business_subscriptions;
  select count(*) into v_open_tickets from public.support_tickets where status not in ('resolved','closed');
  select count(*) into v_paid_invoices from public.subscription_invoices where status = 'paid';
  return jsonb_build_object('businesses',v_businesses,'users',v_users,'subscriptions',v_subscriptions,'open_support_tickets',v_open_tickets,'paid_subscription_invoices',v_paid_invoices,'generated_at',now());
end; $$;
revoke all on function public.get_platform_admin_overview() from public, anon;
grant execute on function public.get_platform_admin_overview() to authenticated;
