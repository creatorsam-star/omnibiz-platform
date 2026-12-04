# EscrowPay integration status — OmniBiz

Last reviewed: 2026-12-04

## Confirmed
- Supabase Edge Function `escrowpay-connection-check` is active with JWT verification enabled.
- It reads `ESCROW_PAY_SECRET_KEY` from Supabase Edge Function secrets only.
- It performs a read-only GET to `https://production-business-api.escrowpay.app/api/v1/credential-context`.
- The user's test returned `connected: true` and provider HTTP 200.
- The API key is never returned to the browser or logged by the function.
- No transaction was created and no money moved.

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
- Transaction explorer paths include `/api/v1/transactions` and show fields such as `amount_minor`, `funding_mode`, `payer`, `beneficiary`, and `type`.

Public EscrowPay partner documentation currently describes a different API surface:
- Host/site: `api.escrowpay.app`
- Routes such as `POST /v1/escrows`, `GET /v1/escrows/:id`, and release/refund endpoints.
- Its request shape uses `amount`, `buyer.phone`, `seller.phone`, `reference`, and `terms`.

Do not combine these contracts or infer the request body from the public docs. Before implementing create, status, release, refund, or webhook calls, obtain the OpenAPI schema or full request/response examples from the exact Merchant API Explorer associated with the successfully authenticated key.

## Safety gates before money movement
- Keep the integration test-mode only.
- Never expose `ESCROW_PAY_SECRET_KEY` in frontend code, browser storage, GitHub, logs, or chat.
- Require idempotency keys for every create/release/refund operation where supported.
- Verify webhook signatures against the exact account-specific contract and persist event IDs for replay protection.
- Reconcile provider transaction state before changing OmniBiz accounting state.
- Do not describe OmniBiz database records as escrow custody.
- Do not enable live funds until EscrowPay live/KYB approval, written API Services Agreement, custody/settlement details, dispute/refund rules, fees, data processing terms, and Nigerian regulatory/legal review are complete.

## Current status
Credential authentication: PASS (test key).
Transaction creation: NOT IMPLEMENTED.
Status sync: NOT IMPLEMENTED.
Release/refund: NOT IMPLEMENTED.
Webhooks: NOT IMPLEMENTED.
Live payments: DISABLED.
