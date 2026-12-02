-- Customer receipt confirmation for cash-on-delivery orders.
-- Applied to Supabase as add_customer_delivery_confirmation.
alter table public.orders
  add column if not exists customer_confirmed_at timestamptz;

create index if not exists orders_customer_confirmation_idx
  on public.orders (business_id, customer_confirmed_at, created_at desc)
  where delivery_status = 'delivered';

comment on column public.orders.customer_confirmed_at is
  'Timestamp when the customer confirmed receipt of the delivered order.';
