-- Provider-generated references must resolve to at most one active or verified payment.
-- Manual "recorded" entries are intentionally excluded because their reference field is free-form.
create unique index if not exists payment_records_gateway_reference_unique
on public.payment_records (reference)
where reference is not null and status in ('pending', 'verified');
