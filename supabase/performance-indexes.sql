-- OmniBiz foreign-key and profile RLS performance tuning.
create index if not exists businesses_owner_id_idx on public.businesses(owner_id);
create index if not exists order_items_order_id_idx on public.order_items(order_id);
create index if not exists order_items_product_id_idx on public.order_items(product_id);
create index if not exists orders_customer_id_idx on public.orders(customer_id);
create index if not exists payment_records_order_id_idx on public.payment_records(order_id);
create index if not exists stock_movements_order_id_idx on public.stock_movements(order_id);
create index if not exists stock_movements_product_id_idx on public.stock_movements(product_id);

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles
for select to authenticated using (id = (select auth.uid()));

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));
