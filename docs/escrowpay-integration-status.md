# EscrowPay integration status — OmniBiz

Last reviewed: 2026-12-04

## Confirmed in the EscrowPay Test environment

- Supabase Edge Function `escrowpay-connection-check` is active with JWT verification enabled.
- It reads `ESCROW_PAY_SECRET_KEY` from Supabase Edge Function secrets only.
- It performs a read-only GET to `https://production-business-api.escrowpay.app/api/v1/credential-context`.
- The test credential check returned `connected: true` and provider HTTP 200.
- The API key is never returned to the browser or logged by the function.
- Two simulator-only individual parties were onboarded successfully; both returned active parties with verified identities and payout eligibility. Their IDs and personal test emails are intentionally not committed to this public repository.
- A standard NGN draft transaction was successfully created in the Merchant API Explorer with exact funding, manual release, manual refund, and retain-in-wallet preference. The provider returned a transaction ID and status `draft`.
- The draft reports zero funded, zero released, and zero refunded amounts. No funds moved.
- The response fee estimate was NGN 151.50 for a NGN 100.00 principal (NGN 150 fixed + 1.5% = NGN 1.50), payable by payer at funding. This estimate must be surfaced clearly and reconciled with the provider's current commercial schedule before real checkout is enabled.

## Database preparation

- `marketplace_payment_allocations.provider` now accepts `escrowpay`.
- `seller_payouts.provider` now accepts `escrowpay`.
- Existing allocations and payouts are unchanged.
- These are accounting/provider labels only; they do not hold, release, refund, or transfer funds.

## Important API contract verification gate

The merchant API explorer shown in the user's EscrowPay account uses:
- Host: `production-business-api.escrowpay.app`
- Auth header: `X-API-Key`
- Read-only credential endpoint: `GET /api/v1/credential-context`
- Party onboarding: `POST /api/v1/parties/onboard`
- Sandbox fixtures: `GET /api/v1/sandbox/identity-fixtures`
- Draft transaction creation: `POST /api/v1/transactions`
- Transaction request fields include `amount_minor`, `funding_mode`, `payer`, `beneficiary`, and `type`.

Public EscrowPay partner documentation describes a different API surface:
- Host/site: `api.escrowpay.app`
- Routes such as `POST /v1/escrows`, `GET /v1/escrows/:id`, and release/refund endpoints.
- Its request shape uses `amount`, `buyer.phone`, `seller.phone`, `reference`, and `terms`.

Do not combine these contracts. The Merchant API Explorer's exact Get Transaction, activation, funding/payment-account, release, refund, webhook, and error-response schemas still need to be captured before those operations are implemented.

## Safety gates before money movement

- Keep the integration test-mode only.
- Never expose `ESCROW_PAY_SECRET_KEY` in frontend code, browser storage, GitHub, logs, or chat.
- Require a fresh idempotency key for every create/release/refund write where supported; never reuse one across different operations.
- Verify webhook signatures against the exact account-specific contract and persist event IDs for replay protection.
- Reconcile provider transaction state before changing OmniBiz accounting state.
- Do not describe OmniBiz database records as escrow custody.
- Do not activate, fund, release, or refund the current sandbox draft as part of routine development.
- Do not enable live funds until EscrowPay live/KYB approval, written API Services Agreement, custody/settlement details, dispute/refund rules, fees, data processing terms, and Nigerian regulatory/legal review are complete.

## Current status

Credential authentication: PASS (test key).
Sandbox party onboarding: PASS (two simulator parties).
Merchant API draft creation: PASS (one test draft created manually in API Explorer).
Backend transaction creation: NOT IMPLEMENTED.
Get Transaction/status sync: NOT IMPLEMENTED.
Activation/funding: NOT IMPLEMENTED.
Release/refund: NOT IMPLEMENTED.
Webhooks: NOT IMPLEMENTED.
Live payments: DISABLED.
