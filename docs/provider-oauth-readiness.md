# Provider OAuth readiness and implementation gates

Last reviewed: 2026-12-01

## Repository and environment audit
- Default branch: `main`.
- The two integration foundation migrations are present in Supabase migration history exactly once:
  - `20261201221121_create_secure_business_integrations_foundation`
  - `20261201221133_restrict_client_integration_connection_state`
- Existing `business_integrations` and `integration_events` tables are present with RLS enabled.
- Current Edge Functions are active for the existing app/payment workflows. Provider OAuth start/callback, token refresh, disconnect, Facebook Page selection, WhatsApp Embedded Signup completion and signed Meta webhook Edge Functions are deployed; real app credential and end-to-end provider tests remain.
- GitHub validation workflow checks browser JavaScript syntax, local asset references, selected Edge Function type checks, and customer portal/Paystack tests.
- The Pages deployment workflow publishes GitHub Pages. It is not evidence that the separate Cloudflare Worker is deployed.
- CI for the latest UI/doc pushes was queued at the time of this review; a queued run is not a passing check.

## OAuth flow design (not yet deployed)
1. The signed-in browser requests a connection start for a selected business/provider. The Edge Function validates the user's JWT and independently verifies owner/admin membership for that business.
2. The server creates a cryptographically random state value (minimum 256 bits), stores only a SHA-256 hash with provider, business, user, exact redirect URI and a short expiry, then redirects to the provider.
3. The callback validates provider, exact redirect URI and state hash, then atomically consumes the state row. Expired, reused, mismatched or cross-business state must fail closed.
4. The callback exchanges the authorization code server-side using provider credentials stored in Supabase Edge Function Secrets. Provider tokens never reach browser code.
5. The callback validates the provider response, account identity, granted scopes and expiry. It encrypts access/refresh tokens using AES-GCM with a dedicated 256-bit key held only in Edge Function Secrets. Ciphertext, IV, key version and expiry go to a server-only credential store.
6. Only after the credential write succeeds does trusted server-side code set the public metadata row to `connected`. Browser clients can create pending placeholders but cannot set connected state, provider IDs or granted scopes.
7. Refresh, revocation and disconnect are server-only operations. Disconnect revokes with the provider where supported, deletes encrypted credentials, and changes the public status.
8. Webhooks validate the provider's signature against the raw body, deduplicate event IDs, rate-limit, and persist only minimal audit metadata.

### Required server-side data model (implementation pending)
- OAuth state: hashed state, business ID, initiating user ID, provider, redirect URI, created/expiry/consumed timestamps.
- Credentials: business ID, provider, provider account ID, encrypted access token, encrypted refresh token (nullable), IV(s), key version, granted scopes, token expiry, created/updated timestamps.
- Both tables must be inaccessible to `anon` and `authenticated`; only trusted server-side code should read/write them. Do not store tokens in `public.business_integrations.metadata`.
- Use a separate per-project encryption key in Edge Function Secrets, not a key stored beside ciphertext in Postgres. Plan key rotation and re-encryption before production.
- Never log authorization codes, state values, tokens, client secrets, webhook secrets, message bodies or raw webhook payloads.

## Provider-specific implementation decisions

### Meta: WhatsApp Business Platform
- Use WhatsApp Cloud API and evaluate Embedded Signup for third-party merchant onboarding.
- Meta's partner app-review material calls for Advanced Access to `business_management` and `whatsapp_business_management`; messaging requires `whatsapp_business_messaging`.
- A real integration also needs business/WABA/phone-number onboarding, template and opt-in controls, webhook verification/signature validation, messaging-window rules and pricing controls.
- Keep this provider disabled until a Meta developer app, business assets, required permissions and test number are available.

### Meta: Instagram
- Do not assume one universal Instagram OAuth path.
- Instagram Login is a distinct route for eligible Professional accounts and does not require a linked Facebook Page; it has its own `instagram_business_*` permissions.
- The Facebook Login/Page route for messaging uses Page-linked assets and different permissions. Choose the route based on the actual feature (publishing, comments, or inbox).
- Personal accounts are not equivalent to eligible Professional accounts.

### Meta: Facebook Pages
- Require the authorizing person to have the necessary Page task/role.
- Request only feature-specific permissions. Webhook verification GET requests and `X-Hub-Signature-256` validation on POST requests are required parts of the webhook implementation.
- Meta apps in Development mode are limited to app-role/test activity; public merchant use requires the relevant review and permission grants.

### TikTok
- The current app provides a manual share handoff only: copy caption, open TikTok, and let the merchant choose media and publish.
- Direct Post needs the Content Posting API, approved `video.publish` scope and user authorization. The UI must query creator info, present the creator's allowed privacy options, preview the post and obtain explicit consent.
- TikTok's current Content Sharing Guidelines restrict unaudited clients to private-viewing posts and cap unaudited clients at five posting users per 24-hour window. Public posting requires the API client to pass TikTok's audit. Creator and post caps still apply.
- Do not implement automatic publishing until TikTok approval/audit, account authorization, domain verification (if using URL pull), status polling/webhooks and mobile QA are complete.

### Regular WhatsApp
- Keep separate from WhatsApp Business Platform. It is a `wa.me` handoff into the user's installed WhatsApp app, with the user reviewing and sending.
- It does not need OAuth, API credentials, private-chat access, inbox sync or automated send permissions.
- Device QA is still required before calling the feature fully verified.

## Verification and launch gates
- Automated checks: browser syntax, assets, Deno type checks and existing tests must pass on the latest commit.
- Security checks: two businesses/two users; owner/admin can initiate only their own business connection; staff/viewer denied; state expiry/replay/provider/redirect mismatch denied; tokens absent from browser responses/logs; ciphertext cannot be decrypted without the Edge Function Secret; disconnect removes credentials.
- Provider checks: use test/development accounts and test numbers; validate webhook signatures and replay handling; complete provider review before production access.
- Deployment: verify Cloudflare Worker separately from GitHub Pages; run physical Android/iOS checks.
- No production release or live messaging/posting until all gates pass.

## Official references
- Supabase Edge Function secrets: https://supabase.com/docs/guides/functions/secrets
- Supabase Vault encryption model: https://supabase.com/docs/guides/database/vault
- Meta WhatsApp overview: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview
- Meta WhatsApp App Review: https://developers.facebook.com/docs/whatsapp/solution-providers/app-review/sample-submission/
- Meta Instagram Login changelog: https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/
- Meta webhooks: https://developers.facebook.com/docs/graph-api/webhooks/getting-started/
- TikTok Direct Post: https://developers.tiktok.com/docs/en/content-posting-api-get-started
- TikTok sharing guidelines: https://developers.tiktok.com/docs/en/content-sharing-guidelines
