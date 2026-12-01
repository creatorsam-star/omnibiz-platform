alter table public.products add column if not exists cost_price numeric(14,2) not null default 0 check (cost_price >= 0);
alter table public.order_items add column if not exists unit_cost numeric(14,2) check (unit_cost is null or unit_cost >= 0);
create index if not exists order_items_product_cost_idx on public.order_items(product_id) where product_id is not null;
