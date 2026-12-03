-- OmniBiz marketplace protection and payout accounting foundation.
-- Applied to Supabase on 2026-12-03. This schema does not hold or transfer funds.
create table if not exists public.marketplace_payment_allocations (
 id uuid primary key default gen_random_uuid(), order_id uuid not null unique references public.orders(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete restrict,
 provider text not null default 'unconfigured' check(provider in ('unconfigured','paystack','other')),
 provider_transaction_reference text unique, currency text not null default 'NGN' check(currency='NGN'),
 gross_minor bigint not null check(gross_minor>0), provider_fee_minor bigint not null default 0 check(provider_fee_minor>=0),
 platform_fee_minor bigint not null default 0 check(platform_fee_minor>=0), seller_net_minor bigint not null check(seller_net_minor>=0),
 payment_state text not null default 'pending' check(payment_state in ('pending','authorized','captured','failed','refunded')),
 settlement_state text not null default 'blocked' check(settlement_state in ('blocked','held','releasable','released','refunded','disputed')),
 captured_at timestamptz, released_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint marketplace_allocation_amounts_valid check(provider_fee_minor+platform_fee_minor+seller_net_minor=gross_minor)
);
create index if not exists marketplace_payment_allocations_business_created_idx on public.marketplace_payment_allocations(business_id,created_at desc);
create index if not exists marketplace_payment_allocations_state_idx on public.marketplace_payment_allocations(settlement_state,created_at);
create table if not exists public.seller_payout_accounts (
 id uuid primary key default gen_random_uuid(), business_id uuid not null unique references public.businesses(id) on delete restrict,
 provider text not null default 'unconfigured' check(provider in ('unconfigured','paystack','other')), provider_recipient_code text,
 bank_code text, bank_name text, account_name text, account_last4 text check(account_last4 is null or account_last4 ~ '^[0-9]{4}$'),
 verification_status text not null default 'not_started' check(verification_status in ('not_started','pending','verified','rejected','disabled')),
 verified_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.marketplace_disputes (
 id uuid primary key default gen_random_uuid(), order_id uuid not null unique references public.orders(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete restrict,
 opened_by_type text not null check(opened_by_type in ('buyer','seller','platform')), opened_by_user_id uuid references auth.users(id) on delete set null,
 category text not null check(category in ('not_received','wrong_item','damaged_item','missing_items','seller_non_delivery','buyer_misconduct','payment_issue','other')),
 description text not null check(length(trim(description)) between 10 and 5000),
 status text not null default 'open' check(status in ('open','under_review','awaiting_buyer','awaiting_seller','resolved_buyer','resolved_seller','closed')),
 resolution text check(resolution is null or length(resolution)<=5000), resolved_by uuid references auth.users(id) on delete set null,
 resolved_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists marketplace_disputes_business_status_idx on public.marketplace_disputes(business_id,status,created_at desc);
create table if not exists public.marketplace_dispute_events (
 id uuid primary key default gen_random_uuid(), dispute_id uuid not null references public.marketplace_disputes(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete restrict,
 actor_type text not null check(actor_type in ('buyer','seller','platform','system')), actor_user_id uuid references auth.users(id) on delete set null,
 event_type text not null check(event_type in ('opened','evidence_added','message_added','status_changed','resolution_recorded','note_added')),
 message text not null default '' check(length(message)<=5000), metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index if not exists marketplace_dispute_events_dispute_created_idx on public.marketplace_dispute_events(dispute_id,created_at);
create table if not exists public.marketplace_dispute_evidence (
 id uuid primary key default gen_random_uuid(), dispute_id uuid not null references public.marketplace_disputes(id) on delete restrict,
 business_id uuid not null references public.businesses(id) on delete restrict,
 uploaded_by_type text not null check(uploaded_by_type in ('buyer','seller','platform')), uploaded_by uuid references auth.users(id) on delete set null,
 object_path text not null check(length(object_path) between 1 and 500),
 content_type text not null check(content_type in ('image/jpeg','image/png','image/webp','application/pdf','video/mp4')),
 file_size_bytes bigint not null check(file_size_bytes between 1 and 10485760), created_at timestamptz not null default now(), unique(dispute_id,object_path)
);
create table if not exists public.seller_payouts (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete restrict,
 currency text not null default 'NGN' check(currency='NGN'), amount_minor bigint not null check(amount_minor>0),
 status text not null default 'queued' check(status in ('queued','processing','paid','failed','reversed','cancelled')),
 provider text not null default 'unconfigured' check(provider in ('unconfigured','paystack','other')),
 provider_transfer_reference text unique, idempotency_reference text not null unique,
 failure_reason text check(failure_reason is null or length(failure_reason)<=2000), requested_at timestamptz not null default now(),
 processed_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists seller_payouts_business_created_idx on public.seller_payouts(business_id,created_at desc);
create table if not exists public.marketplace_money_movements (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete restrict,
 order_id uuid references public.orders(id) on delete restrict, payout_id uuid references public.seller_payouts(id) on delete restrict,
 entry_type text not null check(entry_type in ('buyer_payment','provider_fee','platform_commission','seller_earning','refund','payout','payout_reversal','manual_adjustment')),
 direction text not null check(direction in ('credit','debit')), amount_minor bigint not null check(amount_minor>0),
 currency text not null default 'NGN' check(currency='NGN'), reference text not null unique, provider_reference text,
 description text not null default '' check(length(description)<=1000), created_at timestamptz not null default now(),
 constraint money_movement_order_or_payout check(order_id is not null or payout_id is not null or entry_type='manual_adjustment')
);
create index if not exists marketplace_money_movements_business_created_idx on public.marketplace_money_movements(business_id,created_at desc);
create or replace function public.prevent_marketplace_financial_mutation()
returns trigger language plpgsql set search_path='' as $fn$
begin raise exception 'Marketplace financial and dispute audit records are immutable'; end;
$fn$;
revoke all on function public.prevent_marketplace_financial_mutation() from public,anon,authenticated;
create trigger marketplace_money_movements_immutable before update or delete on public.marketplace_money_movements for each row execute function public.prevent_marketplace_financial_mutation();
create trigger marketplace_dispute_events_immutable before update or delete on public.marketplace_dispute_events for each row execute function public.prevent_marketplace_financial_mutation();
create trigger marketplace_dispute_evidence_immutable before update or delete on public.marketplace_dispute_evidence for each row execute function public.prevent_marketplace_financial_mutation();
alter table public.marketplace_payment_allocations enable row level security;
alter table public.seller_payout_accounts enable row level security;
alter table public.marketplace_disputes enable row level security;
alter table public.marketplace_dispute_events enable row level security;
alter table public.marketplace_dispute_evidence enable row level security;
alter table public.seller_payouts enable row level security;
alter table public.marketplace_money_movements enable row level security;
revoke all on public.marketplace_payment_allocations,public.seller_payout_accounts,public.marketplace_disputes,public.marketplace_dispute_events,public.marketplace_dispute_evidence,public.seller_payouts,public.marketplace_money_movements from public,anon,authenticated;
grant select on public.marketplace_payment_allocations,public.marketplace_disputes,public.marketplace_dispute_events,public.marketplace_dispute_evidence,public.seller_payouts,public.marketplace_money_movements,public.seller_payout_accounts to authenticated;
grant all on public.marketplace_payment_allocations,public.seller_payout_accounts,public.marketplace_disputes,public.marketplace_dispute_events,public.marketplace_dispute_evidence,public.seller_payouts,public.marketplace_money_movements to service_role;
create policy "Business members read marketplace allocations" on public.marketplace_payment_allocations for select to authenticated using(public.is_business_member(business_id));
create policy "Owners and admins read seller payout accounts" on public.seller_payout_accounts for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
create policy "Business members read marketplace disputes" on public.marketplace_disputes for select to authenticated using(public.is_business_member(business_id));
create policy "Business members read dispute events" on public.marketplace_dispute_events for select to authenticated using(public.is_business_member(business_id));
create policy "Business members read dispute evidence" on public.marketplace_dispute_evidence for select to authenticated using(public.is_business_member(business_id));
create policy "Owners and admins read seller payouts" on public.seller_payouts for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
create policy "Business members read marketplace money movements" on public.marketplace_money_movements for select to authenticated using(public.is_business_member(business_id));
