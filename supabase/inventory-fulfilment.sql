-- OmniBiz order fulfilment: deduct stock exactly once when an order becomes completed.
-- Run after schema.sql and stock-management.sql in Supabase SQL Editor.

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null unique references public.order_items(id) on delete restrict,
  quantity_change integer not null check (quantity_change < 0),
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_business_created_idx
  on public.stock_movements(business_id, created_at desc);

alter table public.stock_movements enable row level security;
drop policy if exists "Members read stock movements" on public.stock_movements;
create policy "Members read stock movements" on public.stock_movements
for select to authenticated using (public.is_business_member(business_id));
grant select on public.stock_movements to authenticated;
revoke insert, update, delete on public.stock_movements from anon, authenticated;

create or replace function public.deduct_order_stock_on_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare line record;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    for line in
      select oi.id as order_item_id, oi.product_id, oi.quantity, p.business_id
      from public.order_items oi
      join public.products p on p.id = oi.product_id
      where oi.order_id = new.id
      order by p.id
    loop
      -- A completed order can never deduct the same line twice.
      if not exists (
        select 1 from public.stock_movements sm
        where sm.order_item_id = line.order_item_id
      ) then
        update public.products
           set stock = stock - line.quantity,
               updated_at = now()
         where id = line.product_id
           and business_id = new.business_id
           and stock >= line.quantity;
        if not found then
          raise exception 'Insufficient stock for product line %. Increase stock before completing this order.', line.order_item_id;
        end if;

        insert into public.stock_movements
          (business_id, product_id, order_id, order_item_id, quantity_change)
        values
          (new.business_id, line.product_id, new.id, line.order_item_id, -line.quantity);
      end if;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_deduct_stock_on_completion on public.orders;
create trigger orders_deduct_stock_on_completion
after update of status on public.orders
for each row execute function public.deduct_order_stock_on_completion();

-- Prevent edits to order lines after completion, preserving the stock audit trail.
create or replace function public.protect_completed_order_items()
returns trigger
language plpgsql
set search_path = public
as $$
declare target_order uuid;
declare current_status text;
begin
  if tg_op = 'DELETE' then
    target_order := old.order_id;
  else
    target_order := new.order_id;
  end if;
  select status into current_status from public.orders where id = target_order;
  if current_status = 'completed' then
    raise exception 'Items on a completed order cannot be changed';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists protect_completed_order_items on public.order_items;
create trigger protect_completed_order_items
before insert or update or delete on public.order_items
for each row execute function public.protect_completed_order_items();


-- Trigger functions are invoked by PostgreSQL triggers, not directly through the API.
revoke all on function public.deduct_order_stock_on_completion() from public, anon, authenticated;
revoke all on function public.protect_completed_order_items() from public, anon, authenticated;
