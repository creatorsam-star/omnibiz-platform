# OmniBiz payment integration plan

## Current state

The Payments page is a manual payment register. It does not collect money, connect to a bank, or automatically confirm transfers. Do not describe an order as paid based only on a browser redirect, screenshot, or customer claim.

## Recommended first provider: Paystack (Nigeria)

Use Paystack-hosted Checkout as the first integration because it supports one checkout flow across the payment channels enabled for a merchant, including cards and bank transfers where available. Customers can choose the supported method at checkout.

Official references:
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
5. The provider sends a webhook to a server-side endpoint. Verify the provider signature/hash before processing it.
6. Verify the transaction with the provider API and compare the verified amount, currency, reference, and expected order. Handle duplicate webhook deliveries idempotently.
7. Only after server-side verification should the order/payment record be marked paid. Keep payment status separate from order fulfilment status.
8. Record provider reference, method, amount, currency, timestamps, and verification outcome. Never store card numbers, CVV, PINs, OTPs, or online banking credentials.

## Implementation sequence

- [ ] Add payment status and provider reference fields with restrictive RLS.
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
