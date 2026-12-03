-- Customer receipt confirmation for cash-on-delivery orders.
-- Applied to Supabase as add_customer_delivery_confirmation.
alter table public.orders
  add column if not exists customer_confirmed_at timestamptz;

create index if not exists orders_customer_confirmation_idx
  on public.orders (business_id, customer_confirmed_at, created_at desc)
  where delivery_status = 'delivered';

comment on column public.orders.customer_confirmed_at is
  'Timestamp when the customer confirmed receipt of the delivered order.';

 
-- Prevent staff/browser clients from marking a delivered order complete.
-- Customer confirmation is written by the server-side public-order-status function.
create or replace function public.protect_customer_delivery_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and new.customer_confirmed_at is distinct from old.customer_confirmed_at then
    raise exception 'Only the customer delivery confirmation service can record receipt';
  end if;

  if new.status = 'completed'
     and new.customer_confirmed_at is null
     and (
       new.delivery_status <> 'not_required'
       or exists(
         select 1 from public.payment_records pr
         where pr.order_id = new.id and pr.method = 'cash'
       )
     ) then
    raise exception 'A cash-on-delivery order can only be completed after the customer confirms delivery';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_customer_delivery_confirmation on public.orders;
create trigger protect_customer_delivery_confirmation
before update of customer_confirmed_at, status on public.orders
for each row execute function public.protect_customer_delivery_confirmation();

revoke all on function public.protect_customer_delivery_confirmation() from public, anon, authenticated;
