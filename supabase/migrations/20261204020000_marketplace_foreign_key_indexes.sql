-- Cover previously unindexed foreign keys used by marketplace audit and review records.
-- Partial indexes omit nullable actor/payout references while still covering FK lookups.
create index if not exists marketplace_dispute_events_actor_user_idx
  on public.marketplace_dispute_events (actor_user_id)
  where actor_user_id is not null;

create index if not exists marketplace_dispute_events_business_idx
  on public.marketplace_dispute_events (business_id);

create index if not exists marketplace_dispute_evidence_business_idx
  on public.marketplace_dispute_evidence (business_id);

create index if not exists marketplace_dispute_evidence_uploaded_by_idx
  on public.marketplace_dispute_evidence (uploaded_by)
  where uploaded_by is not null;

create index if not exists marketplace_disputes_opened_by_user_idx
  on public.marketplace_disputes (opened_by_user_id)
  where opened_by_user_id is not null;

create index if not exists marketplace_disputes_resolved_by_idx
  on public.marketplace_disputes (resolved_by)
  where resolved_by is not null;

create index if not exists marketplace_money_movements_payout_idx
  on public.marketplace_money_movements (payout_id)
  where payout_id is not null;

create index if not exists seller_reviews_customer_idx
  on public.seller_reviews (customer_id)
  where customer_id is not null;
