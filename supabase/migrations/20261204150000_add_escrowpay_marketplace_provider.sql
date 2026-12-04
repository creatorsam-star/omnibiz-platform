-- Register EscrowPay as an explicit provider for marketplace payment allocations
-- and seller payout records. This does not enable or initiate any money movement.
alter table public.marketplace_payment_allocations
  drop constraint if exists marketplace_payment_allocations_provider_check;
alter table public.marketplace_payment_allocations
  add constraint marketplace_payment_allocations_provider_check
  check (provider in ('unconfigured','paystack','escrowpay','other'));

alter table public.seller_payouts
  drop constraint if exists seller_payouts_provider_check;
alter table public.seller_payouts
  add constraint seller_payouts_provider_check
  check (provider in ('unconfigured','paystack','escrowpay','other'));
