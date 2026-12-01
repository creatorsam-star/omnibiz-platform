create table if not exists public.integration_oauth_states (
  id uuid primary key default gen_random_uuid(),
  state_hash text not null unique check (state_hash ~ '^[a-f0-9]{64}$'),
  business_id uuid not null references public.businesses(id) on delete cascade,
  initiated_by uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('whatsapp_business','instagram','facebook_pages','tiktok','shopify','google_drive','stripe')),
  redirect_uri text not null check (length(redirect_uri) between 1 and 2048),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > created_at)
);

create index if not exists integration_oauth_states_expiry_idx
  on public.integration_oauth_states (expires_at)
  where consumed_at is null;
create index if not exists integration_oauth_states_business_idx
  on public.integration_oauth_states (business_id, created_at desc);

create table if not exists public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  provider text not null check (provider in ('whatsapp_business','instagram','facebook_pages','tiktok','shopify','google_drive','stripe')),
  provider_account_id text not null,
  encrypted_access_token text not null,
  access_token_iv text not null,
  encrypted_refresh_token text,
  refresh_token_iv text,
  encryption_key_version smallint not null default 1 check (encryption_key_version > 0),
  granted_scopes text[] not null default '{}',
  token_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, provider),
  check ((encrypted_refresh_token is null) = (refresh_token_iv is null))
);

create index if not exists integration_credentials_provider_account_idx
  on public.integration_credentials (provider, provider_account_id);

alter table public.integration_oauth_states enable row level security;
alter table public.integration_credentials enable row level security;

revoke all on public.integration_oauth_states from anon, authenticated;
revoke all on public.integration_credentials from anon, authenticated;
grant all on public.integration_oauth_states to service_role;
grant all on public.integration_credentials to service_role;

comment on table public.integration_oauth_states is
  'Server-only one-time OAuth state records. Store only SHA-256 state hashes; never raw state values.';
comment on table public.integration_credentials is
  'Server-only encrypted provider credentials. Token columns must contain AES-GCM ciphertext, never plaintext. Encryption keys belong only in Edge Function Secrets.';
comment on column public.integration_credentials.encrypted_access_token is
  'AES-GCM ciphertext encoded as base64; never plaintext.';
comment on column public.integration_credentials.encrypted_refresh_token is
  'Nullable AES-GCM ciphertext encoded as base64; never plaintext.';
