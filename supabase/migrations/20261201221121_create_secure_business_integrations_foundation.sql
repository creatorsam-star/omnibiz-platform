create table public.business_integrations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  provider text not null check (provider in ('whatsapp_business','instagram','facebook_pages','tiktok','shopify','google_drive','stripe')),
  provider_account_id text,
  display_name text,
  status text not null default 'pending' check (status in ('pending','connected','error','disconnected')),
  granted_scopes text[] not null default '{}',
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz,
  last_error_code text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, provider)
);
create index business_integrations_business_id_idx on public.business_integrations (business_id);
create index business_integrations_provider_status_idx on public.business_integrations (provider, status);
alter table public.business_integrations enable row level security;
revoke all on table public.business_integrations from anon, authenticated;
grant select, insert, update, delete on table public.business_integrations to authenticated;
create policy "Business admins can view integrations" on public.business_integrations for select to authenticated using ((select public.has_business_role(business_id, array['owner','admin']::text[])));
create policy "Business admins can add pending integrations" on public.business_integrations for insert to authenticated with check ((select public.has_business_role(business_id, array['owner','admin']::text[])) and (connected_by is null or connected_by = (select auth.uid())) and status in ('pending','disconnected') and provider_account_id is null and connected_at is null and cardinality(granted_scopes) = 0);
create policy "Business admins can update pending integration settings" on public.business_integrations for update to authenticated using ((select public.has_business_role(business_id, array['owner','admin']::text[]))) with check ((select public.has_business_role(business_id, array['owner','admin']::text[])) and status in ('pending','disconnected') and provider_account_id is null and connected_at is null and cardinality(granted_scopes) = 0);
create policy "Business admins can remove integrations" on public.business_integrations for delete to authenticated using ((select public.has_business_role(business_id, array['owner','admin']::text[])));
create table public.integration_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  integration_id uuid references public.business_integrations(id) on delete set null,
  provider text not null check (provider in ('whatsapp_business','instagram','facebook_pages','tiktok','shopify','google_drive','stripe')),
  event_type text not null check (length(event_type) between 1 and 80),
  outcome text not null check (outcome in ('accepted','rejected','processed','failed')),
  provider_event_id text,
  error_code text,
  occurred_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);
create index integration_events_business_time_idx on public.integration_events (business_id, occurred_at desc);
create index integration_events_integration_time_idx on public.integration_events (integration_id, occurred_at desc);
alter table public.integration_events enable row level security;
revoke all on table public.integration_events from anon, authenticated;
grant select on table public.integration_events to authenticated;
create policy "Business admins can view integration events" on public.integration_events for select to authenticated using ((select public.has_business_role(business_id, array['owner','admin']::text[])));
comment on table public.business_integrations is 'Provider connection metadata only. OAuth access and refresh tokens must be encrypted and stored server-side, never in this table or browser clients.';
comment on column public.business_integrations.metadata is 'Non-secret provider metadata only. Never store access tokens, refresh tokens, client secrets, or webhook secrets here.';
comment on table public.integration_events is 'Minimal integration audit events. Do not store raw webhook payloads, message content, tokens, or personal data.';
