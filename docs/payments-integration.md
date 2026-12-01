# OmniBiz payment integration plan

## Current state

The Payments page is a manual payment register. It can now associate a manually entered payment with an existing order and displays the record status/order reference. It does not collect money, connect to a bank, or automatically confirm transfers. A manually entered record remains `recorded`, never `verified`. Do not describe an order as paid based only on a browser redirect, screenshot, or customer claim.

## Recommended first provider: Paystack (Nigeria)

Use Paystack-hosted Checkout as the first integration because it supports one checkout flow across the payment channels enabled for a merchant, including cards and bank transfers where available. Customers can choose the supported method at checkout.

Official references (checked 1 December 2026):
- https://paystack.com/docs/v2/payments/online/checkout
- https://paystack.com/docs/api/transaction/
- https://paystack.com/docs/payments/webhooks/
- https://paystack.com/docs/payments/payment-channels/

Flutterwave is a possible alternative/provider adapter. Its Nigeria bank-transfer flow can generate transfer account details and notify the server by webhook:
- https://developer.flutterwave.com/docs/collections-inflow/bank-transfer/ngn
- https://developer.flutterwave.com/docs/webhooks

## Required secure architecture

1. A signed-in business owner/staff member creates a checkout request for an existing order.
2. A server-side Supabase Edge Function validates the user's membership, loads the order from the database, and calculates the amount from trusted database values. Never trust a client-supplied amount.
3. The Edge Function initializes the provider transaction using a server-side secret stored in Supabase Function Secrets. Never place a provider secret in HTML, JavaScript, GitHub, or supabase-config.js.
4. The browser receives only the hosted checkout URL/access code and opens the provider's checkout page.
5. The provider sends a webhook to a server-side endpoint. For current Paystack integrations, prefer the `Paystack-Signature` webhook signing secret (`whsec_`): verify the timestamp (within 300 seconds), raw request body and HMAC-SHA512 signature before processing. While legacy `X-Paystack-Signature` is still sent, support its HMAC-SHA512 check during migration.
6. Verify the transaction with the provider API and compare the verified amount, currency, reference, and expected order. Handle duplicate webhook deliveries idempotently.
7. Only after server-side verification should the order/payment record be marked paid. Keep payment status separate from order fulfilment status.
8. Record provider reference, method, amount, currency, timestamps, and verification outcome. Never store card numbers, CVV, PINs, OTPs, or online banking credentials.

## Implementation sequence

- [x] Use the existing payment status and provider reference fields; associate manual records with orders.
- [ ] Add gateway-specific idempotency/reference constraints and review RLS for server-side payment writes.
- [ ] Build an Edge Function to initialize checkout from an order ID (not a browser amount).
- [ ] Build a webhook Edge Function with signature verification and idempotent processing.
- [ ] Add a customer-facing Pay button and pending/success/failed states.
- [ ] Test using provider test credentials before any live-mode activation.
- [ ] Add Flutterwave only if it provides a needed channel or better merchant coverage.

## Important limitations

- “Transfer from any bank” cannot be guaranteed universally. Actual transfer rails, virtual-account availability, supported banks, fees, settlement times, and merchant eligibility depend on the provider, account verification, and current country/channel coverage.
- Real payments require a verified merchant account and provider credentials. The business owner must add secret keys directly to Supabase Function Secrets; do not send secrets in chat.
- GitHub Pages is a static host. Payment initialization and webhook verification must run server-side, not in browser JavaScript.
- Provider fees and eligibility should be checked on the provider's current official pricing/account pages before launch.


## Paystack implementation notes

- Initialize transactions only from the backend using `POST https://api.paystack.co/transaction/initialize`.
- Amounts are in the smallest currency unit: NGN amounts must be converted to kobo (₦1 = 100 kobo).
- Restrict checkout channels to those enabled and eligible for the merchant, for example `card` and `bank_transfer`.
- Verify a transaction server-side using `GET /transaction/verify/{reference}`; require `data.status = success`, expected NGN currency and exact expected amount before marking a payment verified.
- Webhook endpoint must read raw bytes before JSON parsing, reject invalid/old signatures, and be idempotent. Never treat a callback redirect as proof of payment.
- Paystack's current webhook signing-secret format is timestamped `Paystack-Signature`; do not rely only on old examples that use `X-Paystack-Signature`.


## Deployed Supabase Edge Functions

Both backend functions are deployed to the OmniBiz Supabase project:

- `paystack-initialize` — authenticated endpoint. Accepts an order ID and customer email, loads the order total from the database, checks business membership, creates a pending payment record, and asks Paystack for a hosted checkout URL.
- `paystack-webhook` — public webhook endpoint. Validates Paystack's timestamped `Paystack-Signature`, verifies the transaction directly with Paystack, checks the reference/currency/amount, and only then marks the payment record `verified`. Duplicate successful events are handled safely.
- Neither function automatically fulfils an order. Payment and fulfilment remain separate.

### One-time owner setup still required

The Supabase connector available to this build can deploy functions but does not expose a secret-management action. Add these values yourself in Supabase Dashboard → Edge Functions → Secrets:

- `PAYSTACK_SECRET_KEY` — use the Paystack **test** secret key first.
- `PAYSTACK_WEBHOOK_SECRET` — generate a Paystack **test webhook signing secret** (starts with `whsec_`).

Never put either value in GitHub, the browser, or this chat. Configure Paystack's test webhook URL as:

`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/paystack-webhook`

Do not enable live payments until test transactions, webhook verification, and the business's Paystack verification are complete.
