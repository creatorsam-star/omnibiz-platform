# OmniBiz payment integration plan

## Current state

The business Payments page remains a manual register for money already received by a seller. Separately, the customer wallet supports Paystack-hosted deposits and wallet-funded marketplace purchases. Wallet deposits are credited only after a verified server-side Paystack webhook. A manual payment record remains `recorded`, never `verified`.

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
5. The provider sends a webhook to a server-side endpoint. OmniBiz verifies the timestamped `Paystack-Signature` using `PAYSTACK_WEBHOOK_SECRET` when configured. If no `whsec_` signing secret is configured, it verifies the legacy `X-Paystack-Signature` against the exact raw request body using the existing `PAYSTACK_SECRET_KEY`. Invalid signatures are rejected before processing.
6. Verify the transaction with the provider API and compare the verified amount, currency, reference, and expected order. Handle duplicate webhook deliveries idempotently.
7. Only after server-side verification should the order/payment record be marked paid. Keep payment status separate from order fulfilment status.
8. Record provider reference, method, amount, currency, timestamps, and verification outcome. Never store card numbers, CVV, PINs, OTPs, or online banking credentials.

## Implementation sequence

- [x] Use the existing payment status and provider reference fields; associate manual records with orders.
- [x] Build an authenticated Edge Function to initialize checkout from a database order ID (not a browser amount).
- [x] Build a webhook Edge Function with timestamped signature verification, provider-side transaction verification and duplicate-event handling.
- [x] Add a workspace Orders action that creates a hosted payment link for the customer; the public storefront redirects customers to hosted checkout.
- [x] Block payment-link creation for cancelled/completed orders and orders with an already verified payment.
- [x] Add a partial unique database index for active/verified provider references and limit webhook lookup to those payment states.
- [x] Add automated signature tests and CI type-checks for both Paystack Edge Functions.
- [x] Support both modern timestamped `Paystack-Signature` and legacy `X-Paystack-Signature` verification, so a separate `whsec_` key is not a blocker while the Paystack secret key remains active.\n- [ ] Complete a real test checkout/webhook round trip and confirm delivery in Paystack/Supabase logs.
- [ ] Review gateway-specific idempotency/reference constraints and complete production RLS review before live activation.
- [ ] Add Flutterwave only if it provides a needed channel or better merchant coverage.

## Important limitations

- “Transfer from any bank” cannot be guaranteed universally. Actual transfer rails, virtual-account availability, supported banks, fees, settlement times, and merchant eligibility depend on the provider, account verification, and current country/channel coverage.
- Real payments require a verified merchant account and provider credentials. The business owner must add secret keys directly to Supabase Function Secrets; do not send secrets in chat.
- GitHub Pages is a static host. Payment initialization and webhook verification must run server-side, not in browser JavaScript.
- Provider fees and eligibility should be checked on the provider's current official pricing/account pages before launch.


## Paystack implementation notes

- Initialize transactions only from the backend using `POST https://api.paystack.co/transaction/initialize`.
- Amounts are in the smallest currency unit: NGN amounts must be converted to kobo (₦1 = 100 kobo).
- Checkout initialization explicitly requests `card` and `bank_transfer`; Paystack only displays channels enabled and eligible for the merchant. Actual methods depend on merchant account eligibility and Paystack coverage.
- Verify a transaction server-side using `GET /transaction/verify/{reference}`; require `data.status = success`, expected NGN currency and exact expected amount before marking a payment verified.
- Webhook endpoint reads the raw request body before JSON parsing, rejects invalid signatures, and is idempotent. The modern signature enforces the 300-second timestamp window; the legacy signature is accepted only while the Paystack secret key remains active. Never treat a callback redirect as proof of payment.
- Paystack's current webhook signing-secret format is timestamped `Paystack-Signature`; do not rely only on old examples that use `X-Paystack-Signature`.


## Deployed Supabase Edge Functions

- `wallet-topup-initialize` — authenticated endpoint (version 4). Validates the signed-in user, accepts NGN deposits from ₦100 to ₦5,000,000, creates a pending top-up record and initializes Paystack-hosted checkout. It never credits a wallet from a browser redirect.
- `paystack-webhook` — public webhook endpoint (version 24). Verifies the modern timestamped signature when its `whsec_` secret is configured, and otherwise supports Paystack's legacy `X-Paystack-Signature` using the existing `PAYSTACK_SECRET_KEY`. It verifies transactions directly with Paystack and handles seller payment records and customer wallet top-ups. Wallet credits are idempotent.
- `create-storefront-order` — public storefront endpoint (version 41); for `pay_before_delivery`, a valid `sk_test_` or `sk_live_` Paystack secret is required and initialization explicitly requests `card` and `bank_transfer` channels. Keeps Cash on Delivery and supports an optional signed-in wallet payment. Wallet checkout debits the buyer's wallet atomically, marks the payment verified and advances the order to processing.
- `paystack-initialize` — intentionally disabled for direct seller-order online payment (HTTP 410). Paystack card/bank checkout is initiated only through the public storefront order flow (`create-storefront-order` v40); manually created seller orders do not receive direct Paystack links.
- Wallet cancellation trigger automatically returns the wallet debit to the buyer's wallet if a wallet-paid order is cancelled, including checkout finalization failures.
- `subscribe_business_with_wallet` — authenticated database function. Only workspace owners/admins can pay for a priced premium plan from their personal OmniBiz wallet. Subscription is prepaid for one month and does not auto-renew.


- The storefront checkout guard accepts both Paystack test and live secret-key formats. Keep the test key configured until the full test checkout/webhook round trip passes; only then switch the secret to a live key and activate production checkout.

### Wallet security and availability

- Wallets are tied to a signed-in customer account, use NGN/kobo integer accounting, and expose only the owner's balance and transaction history.
- Wallet ledger entries cannot be updated or deleted by clients. Top-up credits can only be issued by the service role after webhook verification; wallet debits require the authenticated wallet owner.
- Wallet balances can be used at storefront checkout and for workspace premium subscriptions.
- Starter and Growth plan prices are currently unset (`monthly_price_minor = NULL`). The subscribe buttons stay disabled until the platform owner sets their monthly NGN prices.
- The wallet schema reference is `supabase/customer-wallet-ledger.sql`; Edge Function sources are tracked under `supabase/functions/`.

### One-time owner setup still required

The Supabase connector available to this build can deploy functions but does not expose a secret-management action. Add these values yourself in Supabase Dashboard → Edge Functions → Secrets:

- `PAYSTACK_SECRET_KEY` — use the Paystack **test** secret key first.
- `PAYSTACK_WEBHOOK_SECRET` — optional for the current test setup. A Paystack **test webhook signing secret** (`whsec_`) is recommended for the modern timestamped signature, but it is not required to proceed: the deployed webhook already verifies the legacy `X-Paystack-Signature` with `PAYSTACK_SECRET_KEY` while that key remains active.

Never put either value in GitHub, the browser, or this chat. Configure Paystack's test webhook URL as:

`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/paystack-webhook`

Do not enable live payments until test transactions, webhook verification, and the business's Paystack verification are complete.


### Test-mode checklist

1. In the Paystack Dashboard, switch to **Test Mode** and ensure the test secret key is configured in Supabase. Generating a separate `whsec_` signing secret is optional; the current webhook supports legacy signature verification with the test secret key.
2. In Supabase Dashboard → Edge Functions → Secrets, ensure `PAYSTACK_SECRET_KEY` contains the Paystack test secret key. Add `PAYSTACK_WEBHOOK_SECRET` only if you have a signing secret. Do not use live keys yet.
3. In Paystack Test Mode → Developers / API Configuration, set the webhook URL to the endpoint above.
4. Sign in to OmniBiz, create a small-value pending order with a valid customer email, then open Orders → **Payment link** and send the copied hosted checkout URL to the test customer.
5. Complete the checkout using Paystack's official test payment details. Do not enter real card or bank details while testing.
6. Confirm that the Paystack dashboard shows a successful test transaction and that OmniBiz changes the payment record to `verified`, records the payment method/reference, and moves a pending order to `processing`.
7. Confirm that replaying the webhook does not create a second payment or duplicate receipt. Test failed/abandoned checkout separately.
8. Only after all checks pass should live credentials be considered, and only after Paystack approves the merchant account.

The GitHub Actions workflow now type-checks both payment Edge Functions and runs signature tests for genuine signatures, body tampering, expired timestamps, secret rotation and malformed headers. Automated tests do not replace the real Paystack test-mode round trip.


### Customer wallet test checklist

1. Sign in and open `wallet.html`.
2. Start a small Paystack test-mode top-up (minimum ₦100). The wallet should remain unchanged while the top-up is pending.
3. Confirm the Paystack test payment and check the signed webhook reaches `paystack-webhook`.
4. Verify the top-up row becomes `paid`, exactly one credit ledger entry is created, and the balance increases by the exact kobo amount.
5. Repeat webhook delivery and confirm the balance does not increase again.
6. Place a storefront order using wallet balance; confirm the buyer must be signed in, the balance is debited once, and the order moves to `processing`.
7. Cancel a wallet-paid order and confirm an automatic wallet refund ledger entry restores the balance exactly once.
8. Set Starter/Growth monthly prices before testing premium subscription checkout. Subscription payment is a one-month prepaid debit from the buyer's wallet; it does not auto-renew.

No real-money or live-mode end-to-end wallet test has been performed in this development session.


### Customer purchase history and premium entitlements

- The customer portal (version 13) groups order and support history by the verified sign-in email and store, so repeated checkouts do not fragment a customer's order history across duplicate CRM rows. Product reviews are accepted only for completed orders belonging to that verified email. Customer profiles are matched by escaped email patterns.
- Storefront checkout now reuses an existing customer profile in the same store when the email matches, reducing duplicate CRM records.
- Premium wallet subscriptions synchronize the workspace's AI daily allowance and plan code. Starter/Growth limits are enforced for new team invitations and invitation acceptance.
- Paid plans expire after one prepaid month and do not auto-renew. To avoid double charges, changing to another paid plan is blocked until the current prepaid period ends. When an authenticated workspace action refreshes entitlements after expiry, the workspace returns to Free and its daily AI allowance is reset to the Free plan allowance.
- Free includes 5 daily AI credits and up to 2 team members; Starter includes 25 daily AI credits and up to 5 team members; Growth includes 100 daily AI credits with no fixed team-member cap. Starter and Growth prices remain unset pending an explicit pricing decision; paid checkout stays disabled until prices are configured.


- Wallet top-up initialization requires a confirmed customer email and is rate-limited to five attempts per minute per account.
- Storefront checkout now presents a visible payment selector for Cash on Delivery or OmniBiz wallet; the buyer must sign in with a verified email to choose wallet.


## Published monthly subscription pricing (3 December 2026)
- Starter: ₦2,800/month (user's $2 price converted from the CBN reference rate of ₦1,383.04/USD and rounded to the nearest ₦100).
- Growth: ₦4,200/month (user's $3 price converted at the same reference rate and rounded to the nearest ₦100).
- Prices are stored as NGN minor units (280000 and 420000 kobo) because the current wallet and Paystack subscription flow is NGN-only. These are fixed NGN prices, not automatic live USD conversions; review them when exchange rates materially change.
