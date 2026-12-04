-- Cover remaining public-schema foreign keys that were added after the
-- original security/performance hardening pass.
create index if not exists customer_wallet_transactions_related_order_id_idx
  on public.customer_wallet_transactions (related_order_id);
create index if not exists marketplace_dispute_events_actor_user_id_idx
  on public.marketplace_dispute_events (actor_user_id);
create index if not exists marketplace_dispute_evidence_uploaded_by_idx
  on public.marketplace_dispute_evidence (uploaded_by);
create index if not exists marketplace_disputes_opened_by_user_id_idx
  on public.marketplace_disputes (opened_by_user_id);
create index if not exists marketplace_disputes_resolved_by_idx
  on public.marketplace_disputes (resolved_by);
create index if not exists marketplace_money_movements_order_id_idx
  on public.marketplace_money_movements (order_id);
create index if not exists marketplace_money_movements_payout_id_idx
  on public.marketplace_money_movements (payout_id);
create index if not exists product_reviews_product_id_idx
  on public.product_reviews (product_id);
create index if not exists seller_reviews_customer_id_idx
  on public.seller_reviews (customer_id);
create index if not exists support_tickets_customer_id_idx
  on public.support_tickets (customer_id);
create index if not exists support_tickets_customer_user_id_idx
  on public.support_tickets (customer_user_id);
