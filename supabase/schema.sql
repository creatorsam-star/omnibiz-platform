-- OmniBiz initial database schema
-- Apply in a new Supabase project's SQL Editor. Never put service_role keys in browser code.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  owner_id uuid not null references auth.users(id) on delete restrict,
  currency text not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','staff','viewer')),
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  sku text,
  description text,
  price numeric(14,2) not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, sku)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  reference text not null,
  status text not null default 'pending' check (status in ('pending','processing','completed','cancelled')),
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  total numeric(14,2) not null default 0 check (total >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, reference)
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  item_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) generated always as (quantity * unit_price) stored
);

create table if not exists public.payment_records (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  payer_name text,
  amount numeric(14,2) not null check (amount > 0),
  method text not null check (method in ('bank_transfer','card','cash','other')),
  reference text,
  status text not null default 'recorded' check (status in ('recorded','pending','verified','failed','refunded')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists products_business_idx on public.products(business_id);
create index if not exists customers_business_idx on public.customers(business_id);
create index if not exists orders_business_created_idx on public.orders(business_id, created_at desc);
create index if not exists payments_business_created_idx on public.payment_records(business_id, created_at desc);
create index if not exists memberships_user_idx on public.business_members(user_id, business_id);

-- A user's membership is the boundary for every business record.
create or replace function public.is_business_member(target_business uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.business_members m
    where m.business_id = target_business and m.user_id = auth.uid()
  );
$$;

create or replace function public.has_business_role(target_business uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.business_members m
    where m.business_id = target_business
      and m.user_id = auth.uid()
      and m.role = any(allowed_roles)
  );
$$;

revoke all on function public.is_business_member(uuid) from public;
revoke all on function public.has_business_role(uuid, text[]) from public;
grant execute on function public.is_business_member(uuid) to authenticated;
grant execute on function public.has_business_role(uuid, text[]) to authenticated;

-- Automatically create a profile when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Create a business and its owner membership together.
create or replace function public.create_business(business_name text, business_currency text default 'NGN')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare new_business_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if length(trim(business_name)) not between 1 and 120 then raise exception 'Business name must be 1–120 characters'; end if;
  if business_currency !~ '^[A-Z]{3}$' then raise exception 'Currency must be a 3-letter uppercase code'; end if;
  insert into public.businesses(name, owner_id, currency)
  values (trim(business_name), auth.uid(), business_currency)
  returning id into new_business_id;
  insert into public.business_members(business_id, user_id, role)
  values (new_business_id, auth.uid(), 'owner');
  return new_business_id;
end;
$$;
revoke all on function public.create_business(text, text) from public;
grant execute on function public.create_business(text, text) to authenticated;

-- Enable row-level security on every tenant-owned table.
alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payment_records enable row level security;

create policy "Users read own profile" on public.profiles
for select to authenticated using (id = auth.uid());
create policy "Users update own profile" on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "Members read businesses" on public.businesses
for select to authenticated using (public.is_business_member(id));
create policy "Owners update businesses" on public.businesses
for update to authenticated using (public.has_business_role(id, array['owner','admin']))
with check (public.has_business_role(id, array['owner','admin']));

create policy "Members read membership list" on public.business_members
for select to authenticated using (public.is_business_member(business_id));
create policy "Owners manage memberships" on public.business_members
for all to authenticated
using (public.has_business_role(business_id, array['owner']))
with check (public.has_business_role(business_id, array['owner']));

create policy "Members read products" on public.products
for select to authenticated using (public.is_business_member(business_id));
create policy "Staff insert products" on public.products for insert to authenticated
with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update products" on public.products for update to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff'])) with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete products" on public.products for delete to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff']));

create policy "Members read customers" on public.customers
for select to authenticated using (public.is_business_member(business_id));
create policy "Staff insert customers" on public.customers for insert to authenticated
with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update customers" on public.customers for update to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff'])) with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete customers" on public.customers for delete to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff']));

create policy "Members read orders" on public.orders
for select to authenticated using (public.is_business_member(business_id));
create policy "Staff insert orders" on public.orders for insert to authenticated
with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update orders" on public.orders for update to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff'])) with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete orders" on public.orders for delete to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff']));

create policy "Members read order items" on public.order_items
for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and public.is_business_member(o.business_id))
);
create policy "Staff insert order items" on public.order_items for insert to authenticated
with check (exists (select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff'])));
create policy "Staff update order items" on public.order_items for update to authenticated
using (exists (select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff'])))
with check (exists (select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff'])));
create policy "Staff delete order items" on public.order_items for delete to authenticated
using (exists (select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff'])));

create policy "Members read payment records" on public.payment_records
for select to authenticated using (public.is_business_member(business_id));
create policy "Staff insert payment records" on public.payment_records for insert to authenticated
with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update payment records" on public.payment_records for update to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff'])) with check (public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete payment records" on public.payment_records for delete to authenticated
using (public.has_business_role(business_id,array['owner','admin','staff']));

-- No anonymous access is granted. RLS still applies to authenticated users.
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.businesses to authenticated;
grant select, insert, update, delete on public.business_members to authenticated;
grant select, insert, update, delete on public.products, public.customers, public.orders, public.order_items, public.payment_records to authenticated;


-- Prevent cross-business references and prevent changing the business owner
-- through ordinary table updates. These checks run inside PostgreSQL.
create or replace function public.validate_business_references()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'orders' and new.customer_id is not null then
    if not exists (
      select 1 from public.customers c
      where c.id = new.customer_id and c.business_id = new.business_id
    ) then
      raise exception 'Customer must belong to the same business as the order';
    end if;
  elsif tg_table_name = 'order_items' and new.product_id is not null then
    if not exists (
      select 1 from public.orders o
      join public.products p on p.id = new.product_id
      where o.id = new.order_id and o.business_id = p.business_id
    ) then
      raise exception 'Product must belong to the same business as the order';
    end if;
  elsif tg_table_name = 'payment_records' and new.order_id is not null then
    if not exists (
      select 1 from public.orders o
      where o.id = new.order_id and o.business_id = new.business_id
    ) then
      raise exception 'Order must belong to the same business as the payment';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_validate_business_refs on public.orders;
create trigger orders_validate_business_refs
before insert or update of business_id, customer_id on public.orders
for each row execute function public.validate_business_references();

drop trigger if exists order_items_validate_business_refs on public.order_items;
create trigger order_items_validate_business_refs
before insert or update of order_id, product_id on public.order_items
for each row execute function public.validate_business_references();

drop trigger if exists payments_validate_business_refs on public.payment_records;
create trigger payments_validate_business_refs
before insert or update of business_id, order_id on public.payment_records
for each row execute function public.validate_business_references();

create or replace function public.prevent_business_owner_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.owner_id <> old.owner_id then
    raise exception 'Business ownership changes must use a dedicated transfer workflow';
  end if;
  return new;
end;
$$;

drop trigger if exists businesses_owner_immutable on public.businesses;
create trigger businesses_owner_immutable
before update of owner_id on public.businesses
for each row execute function public.prevent_business_owner_change();


-- Trigger-only functions must not be callable through the public API.
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.validate_business_references() from public, anon, authenticated;
