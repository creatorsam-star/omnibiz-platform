alter table public.payment_records drop constraint if exists payment_records_method_check;
alter table public.payment_records add constraint payment_records_method_check
  check (method = any (array['bank_transfer'::text, 'card'::text, 'cash'::text, 'wallet'::text, 'other'::text]));
