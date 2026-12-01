# OmniBiz integration security foundation

Status: database foundation deployed to Supabase project `lakgfnhuucajpmcbaioz`. Provider OAuth flows and webhook handlers are not yet implemented.

## Tables
- `business_integrations`: one provider connection record per business/provider, provider account metadata, granted scopes, connection status, and timestamps.
- `integration_events`: minimal audit outcomes and deduplication IDs. It deliberately does not store raw webhook bodies or message contents.

## Access model
- Both tables have RLS enabled.
- Anonymous access is revoked.
- Only business owners/admins can view/manage connection metadata.
- Signed-in clients can create pending placeholders and edit only pending/disconnected placeholders. They cannot mark a provider connected, add granted scopes, set provider account IDs, or set a connection timestamp.
- Integration event writes are reserved for trusted server-side functions; authenticated clients have read-only access.

## Secret handling
- Do not store OAuth access/refresh tokens, client secrets, webhook secrets, or raw provider payloads in these tables.
- Provider credentials must be held by server-side Edge Functions and encrypted at rest using server-side secrets/KMS-backed encryption before production.
- Never return provider tokens to browser code or log them.
- Webhooks must verify provider signatures, validate timestamps, deduplicate event IDs, rate-limit, and avoid retaining unnecessary personal data.

## Current limitations
- No provider is connected.
- No OAuth start/callback, token refresh/revocation, webhook endpoint, automatic posting, or automated messaging is live.
- Real connections require provider developer accounts, scopes, review, and end-to-end tests.
- Basic regular WhatsApp remains a user-initiated wa.me handoff, not inbox synchronization.
- TikTok campaign sharing remains manual; the merchant must choose media and publish inside TikTok.

## Verification performed
- Confirmed both tables exist and RLS is enabled.
- Confirmed four policies on `business_integrations` and one read policy on `integration_events`.
- Confirmed anon cannot select either table.
- Confirmed authenticated users cannot insert integration events.
- Live multi-user/role negative tests remain outstanding.
