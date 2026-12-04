-- Speeds up per-customer order history inside a business workspace.
create index if not exists orders_business_customer_created_idx
  on public.orders (business_id, customer_id, created_at desc);