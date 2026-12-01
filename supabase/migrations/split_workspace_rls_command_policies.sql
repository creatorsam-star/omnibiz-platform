-- Split broad FOR ALL policies so existing SELECT policies remain the sole read policies.
-- Role permissions are preserved for INSERT, UPDATE and DELETE.

drop policy if exists "Staff manage products" on public.products;
create policy "Staff insert products" on public.products for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update products" on public.products for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete products" on public.products for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));

drop policy if exists "Staff manage customers" on public.customers;
create policy "Staff insert customers" on public.customers for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update customers" on public.customers for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete customers" on public.customers for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));

drop policy if exists "Staff manage orders" on public.orders;
create policy "Staff insert orders" on public.orders for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update orders" on public.orders for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete orders" on public.orders for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));

drop policy if exists "Staff manage order items" on public.order_items;
create policy "Staff insert order items" on public.order_items for insert to authenticated with check(exists(select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff'])));
create policy "Staff update order items" on public.order_items for update to authenticated using(exists(select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff']))) with check(exists(select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff'])));
create policy "Staff delete order items" on public.order_items for delete to authenticated using(exists(select 1 from public.orders o where o.id=order_items.order_id and public.has_business_role(o.business_id,array['owner','admin','staff'])));

drop policy if exists "Staff manage payment records" on public.payment_records;
create policy "Staff insert payment records" on public.payment_records for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff update payment records" on public.payment_records for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Staff delete payment records" on public.payment_records for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));

drop policy if exists "Editors manage purchase orders" on public.purchase_orders;
create policy "Editors insert purchase orders" on public.purchase_orders for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']) and created_by=(select auth.uid()));
create policy "Editors update purchase orders" on public.purchase_orders for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']) and created_by=(select auth.uid()));
create policy "Editors delete purchase orders" on public.purchase_orders for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));

drop policy if exists "Editors manage purchase order items" on public.purchase_order_items;
create policy "Editors insert purchase order items" on public.purchase_order_items for insert to authenticated with check(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff'])));
create policy "Editors update purchase order items" on public.purchase_order_items for update to authenticated using(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff']))) with check(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff'])));
create policy "Editors delete purchase order items" on public.purchase_order_items for delete to authenticated using(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff'])));

drop policy if exists "Managers manage storefront discounts" on public.storefront_discounts;
create policy "Managers insert storefront discounts" on public.storefront_discounts for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin']));
create policy "Managers update storefront discounts" on public.storefront_discounts for update to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
create policy "Managers delete storefront discounts" on public.storefront_discounts for delete to authenticated using(public.has_business_role(business_id,array['owner','admin']));

drop policy if exists "Editors manage suppliers" on public.suppliers;
create policy "Editors insert suppliers" on public.suppliers for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Editors update suppliers" on public.suppliers for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Editors delete suppliers" on public.suppliers for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));
