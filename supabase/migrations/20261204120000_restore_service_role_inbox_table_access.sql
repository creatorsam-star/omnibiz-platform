-- Restore the service_role privileges needed by the marketplace inbox Edge Function.
-- The browser never receives this role; RLS remains enabled for anon/authenticated clients.
grant select on public.business_members, public.orders, public.customers, public.businesses,
 public.order_items, public.products, public.marketplace_notifications,
 public.marketplace_conversations, public.marketplace_messages
to service_role;
grant select, insert, update on public.marketplace_customer_accounts to service_role;
grant insert, update on public.marketplace_conversations to service_role;
grant insert, update on public.marketplace_messages to service_role;
grant update on public.marketplace_notifications to service_role;
