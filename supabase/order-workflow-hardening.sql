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
