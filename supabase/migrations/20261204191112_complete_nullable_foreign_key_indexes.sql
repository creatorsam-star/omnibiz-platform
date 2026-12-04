-- Full (non-partial) indexes are required to cover nullable foreign keys.
create index if not exists marketplace_dispute_evidence_uploaded_by_fk_idx
  on public.marketplace_dispute_evidence (uploaded_by);
create index if not exists marketplace_disputes_resolved_by_fk_idx
  on public.marketplace_disputes (resolved_by);
