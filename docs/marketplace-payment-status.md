# OmniBiz marketplace payment status

Updated: 2026-12-04

## Checkout methods

- **Cash on delivery:** available through the storefront order endpoint.
- **OmniBiz Wallet:** wallet debit flow is present. The payment-record method constraint was corrected to allow `wallet`.
- **Pay before delivery (Paystack):** storefront now creates the order and stock reservation, initializes a Paystack transaction on the server, and redirects the buyer to the hosted checkout. The server accepts only a Paystack test secret key (`sk_test_`) while this integration is being validated. The Paystack webhook verifies the transaction reference, NGN currency and exact amount before marking the payment verified and moving the order to processing.
- **Protected EscrowPay:** intentionally not selectable yet. The webhook inbox is active, but transaction creation, buyer/seller party onboarding and mapping, verified funding-to-order processing, dispute holds, and delivery-confirmed release/refund are not yet connected end-to-end.

## Safety gates

- Do not enable Paystack live keys until test transactions, webhook retries, abandoned checkout, amount mismatch, duplicate webhook, stock expiry, refund and reconciliation paths have been tested.
- Do not advertise EscrowPay protection or accept escrow funds until OmniBiz has completed EscrowPay business verification and API Services Agreement, party verification/mapping, and the full transaction-to-order lifecycle.
- OmniBiz must not hold customer funds itself. Use the regulated provider's documented custody and settlement arrangement; verify the API Services Agreement and compliance obligations before production.
- No live payment or seller payout was performed by this update.

## Manual items still required

1. In Supabase Edge Function secrets, ensure `PAYSTACK_SECRET_KEY` is a **test** secret key beginning `sk_test_`. Never paste it into chat or commit it.
2. Confirm Paystack's test webhook points to `https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/paystack-webhook` and that `PAYSTACK_WEBHOOK_SECRET` is the matching test webhook secret.
3. Complete EscrowPay KYB and sign its API Services Agreement before requesting live credentials.
4. Provide compatible sandbox seller/buyer party verification fixtures or obtain the correct test onboarding steps from EscrowPay support; do not use invented identity or bank details.
5. Run one end-to-end test order from the public storefront after the test credentials are confirmed.
