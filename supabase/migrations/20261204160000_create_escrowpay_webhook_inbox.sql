create table if not exists public.escrowpay_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_hash text not null unique,
  event_type text not null,
  object_type text,
  object_id text,
  transaction_id text,
  signature_timestamp bigint not null,
  payload jsonb not null,
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text
);

create index if not exists escrowpay_webhook_events_transaction_id_idx
  on public.escrowpay_webhook_events (transaction_id, received_at desc);

alter table public.escrowpay_webhook_events enable row level security;
revoke all on public.escrowpay_webhook_events from anon, authenticated;
grant all on public.escrowpay_webhook_events to service_role;
