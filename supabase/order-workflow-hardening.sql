-- OmniBiz order workflow hardening
-- These statements have already been applied to the active Supabase project.
-- Keep this file as the reproducible SQL record for the changes.

-- Orders are retained for auditability and to avoid cascading away active
-- stock reservations without restoring the reserved inventory. Cancel instead.
drop policy if exists "Staff delete orders" on public.orders;
revoke delete on table public.orders from authenticated;
comment on table public.orders is
  'Order history is retained; cancel orders to release reservations instead of deleting them.';

-- Completed and cancelled are terminal states. Delivery data is immutable
-- after the customer has confirmed receipt.
create or replace function public.guard_terminal_order_states()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('completed','cancelled')
     and new.status is distinct from old.status then
    raise exception 'Completed and cancelled orders are final and cannot be reopened or changed';
  end if;

  if old.customer_confirmed_at is not null
     and new.delivery_status is distinct from old.delivery_status then
    raise exception 'Delivery details are locked after customer confirmation';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_terminal_order_states on public.orders;
create trigger guard_terminal_order_states
before update of status, delivery_status on public.orders
for each row execute function public.guard_terminal_order_states();

revoke all on function public.guard_terminal_order_states() from public, anon, authenticated;

-- The same trigger function is attached to orders, order_items and
-- payment_records. Branch by table before accessing table-specific NEW fields.
create or replace function public.validate_business_references()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'orders' then
    if new.customer_id is not null and not exists (
      select 1 from public.customers c
      where c.id = new.customer_id and c.business_id = new.business_id
    ) then
      raise exception 'Customer must belong to the same business as the order';
    end if;

  elsif tg_table_name = 'order_items' then
    if new.product_id is not null and not exists (
      select 1
      from public.orders o
      join public.products p on p.id = new.product_id
      where o.id = new.order_id and o.business_id = p.business_id
    ) then
      raise exception 'Product must belong to the same business as the order';
    end if;

  elsif tg_table_name = 'payment_records' then
    if new.order_id is not null and not exists (
      select 1 from public.orders o
      where o.id = new.order_id and o.business_id = new.business_id
    ) then
      raise exception 'Order must belong to the same business as the payment';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.validate_business_references() from public, anon, authenticated;


-- Customer-only delivery confirmation. The raw 256-bit token is returned once
-- to the buyer at checkout; only its SHA-256 hash is stored in this private table.
create table if not exists private.order_confirmation_tokens (
  order_id uuid primary key references public.orders(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default (now() + interval '90 days'),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table private.order_confirmation_tokens enable row level security;
revoke all on table private.order_confirmation_tokens from public, anon, authenticated;
grant select, insert, update on table private.order_confirmation_tokens to service_role;

create or replace function public.store_order_confirmation_token(target_order uuid, target_hash text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if target_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid confirmation token hash'; end if;
  insert into private.order_confirmation_tokens(order_id, token_hash) values(target_order, target_hash);
end;
$$;
revoke all on function public.store_order_confirmation_token(uuid,text) from public, anon, authenticated;
grant execute on function public.store_order_confirmation_token(uuid,text) to service_role;

create or replace function public.confirm_order_delivery_with_token(target_order uuid, target_hash text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_confirmed_at timestamptz := now();
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if target_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid confirmation token'; end if;
  select * into v_order from public.orders where id = target_order for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.customer_confirmed_at is not null then return v_order.customer_confirmed_at; end if;
  if v_order.delivery_status <> 'delivered' then raise exception 'Order is not ready for customer confirmation'; end if;
  update private.order_confirmation_tokens set consumed_at = v_confirmed_at
    where order_id = target_order and token_hash = target_hash
      and consumed_at is null and expires_at > v_confirmed_at;
  if not found then raise exception 'Invalid or expired customer confirmation link'; end if;
  update public.orders set customer_confirmed_at = v_confirmed_at, status = 'completed' where id = target_order;
  insert into public.order_activity(business_id,order_id,event_type,description,metadata)
    values(v_order.business_id,target_order,'other','Customer confirmed successful delivery',
      jsonb_build_object('confirmed_at',v_confirmed_at,'source','private_customer_confirmation_link'));
  return v_confirmed_at;
end;
$$;
revoke all on function public.confirm_order_delivery_with_token(uuid,text) from public, anon, authenticated;
grant execute on function public.confirm_order_delivery_with_token(uuid,text) to service_role;

-- Keep the Products page quick +/- stock controls on the same audited path
-- as the Inventory page. Every manual adjustment records actor and reason.
create or replace function public.adjust_product_stock(target_product uuid, stock_change integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.adjust_inventory_stock(
    target_product,
    stock_change,
    'Quick adjustment from Products page'
  );
end;
$$;

revoke all on function public.adjust_product_stock(uuid, integer) from public, anon;
grant execute on function public.adjust_product_stock(uuid, integer) to authenticated;
