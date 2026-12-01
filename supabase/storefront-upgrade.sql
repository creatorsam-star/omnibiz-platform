-- Storefront customisation and discount codes.
alter table public.businesses add column if not exists storefront_tagline text, add column if not exists storefront_announcement text, add column if not exists storefront_theme_color text not null default '#175cd3', add column if not exists storefront_logo_url text, add column if not exists storefront_contact_phone text;
alter table public.products add column if not exists category text;
alter table public.orders add column if not exists discount_code text, add column if not exists discount_amount numeric(12,2) not null default 0 check(discount_amount>=0);
create table if not exists public.storefront_discounts(id uuid primary key default gen_random_uuid(),business_id uuid not null references public.businesses(id) on delete cascade,code text not null,discount_type text not null check(discount_type in ('percentage','fixed')),discount_value numeric(12,2) not null check(discount_value>0),minimum_order numeric(12,2) not null default 0 check(minimum_order>=0),max_redemptions integer check(max_redemptions is null or max_redemptions>0),redemption_count integer not null default 0 check(redemption_count>=0),starts_at timestamptz,ends_at timestamptz,is_active boolean not null default true,created_by uuid references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(business_id,code),check(ends_at is null or starts_at is null or ends_at>starts_at),check(discount_type<>'percentage' or discount_value<=100));
create index if not exists storefront_discounts_business_active_idx on public.storefront_discounts(business_id,is_active);
alter table public.storefront_discounts enable row level security;
drop policy if exists "Workspace members read storefront discounts" on public.storefront_discounts;
create policy "Workspace members read storefront discounts" on public.storefront_discounts for select to authenticated using(public.is_business_member(business_id));
drop policy if exists "Managers manage storefront discounts" on public.storefront_discounts;
create policy "Managers insert storefront discounts" on public.storefront_discounts for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin']::text[]));
create policy "Managers update storefront discounts" on public.storefront_discounts for update to authenticated using(public.has_business_role(business_id,array['owner','admin']::text[])) with check(public.has_business_role(business_id,array['owner','admin']::text[]));
create policy "Managers delete storefront discounts" on public.storefront_discounts for delete to authenticated using(public.has_business_role(business_id,array['owner','admin']::text[]));
grant select,insert,update,delete on public.storefront_discounts to authenticated;
create or replace function public.redeem_storefront_discount(target_business uuid,target_code text,target_subtotal numeric) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.storefront_discounts%rowtype; v_discount numeric(12,2);
begin
if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Service role required'; end if;
select * into d from public.storefront_discounts where business_id=target_business and code=upper(trim(target_code)) and is_active for update;
if not found then raise exception 'Discount code is invalid or inactive'; end if;
if d.starts_at is not null and d.starts_at>now() then raise exception 'Discount code is not active yet'; end if;
if d.ends_at is not null and d.ends_at<=now() then raise exception 'Discount code has expired'; end if;
if target_subtotal<d.minimum_order then raise exception 'Order does not meet the minimum spend'; end if;
if d.max_redemptions is not null and d.redemption_count>=d.max_redemptions then raise exception 'Discount code has reached its usage limit'; end if;
v_discount:=case when d.discount_type='percentage' then round(target_subtotal*d.discount_value/100,2) else d.discount_value end;
v_discount:=least(target_subtotal,greatest(0,v_discount));
update public.storefront_discounts set redemption_count=redemption_count+1,updated_at=now() where id=d.id;
return jsonb_build_object('code',d.code,'discount_amount',v_discount);
end; $$;
revoke all on function public.redeem_storefront_discount(uuid,text,numeric) from public,anon,authenticated;
grant execute on function public.redeem_storefront_discount(uuid,text,numeric) to service_role;
comment on column public.businesses.storefront_theme_color is 'Hex accent colour used by public storefront.';
comment on column public.products.category is 'Optional storefront product category.';
