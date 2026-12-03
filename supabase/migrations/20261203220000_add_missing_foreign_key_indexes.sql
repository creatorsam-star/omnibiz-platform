create index if not exists platform_admins_created_by_idx on private.platform_admins (created_by);
create index if not exists business_integrations_connected_by_idx on public.business_integrations (connected_by);
create index if not exists integration_oauth_states_initiated_by_idx on public.integration_oauth_states (initiated_by);
create index if not exists supplier_payments_reversed_by_idx on public.supplier_payments (reversed_by);