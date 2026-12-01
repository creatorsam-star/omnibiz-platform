# OmniBiz provider OAuth deployment and setup

## Deployed Edge Functions

Base URL: `https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/`

| Function | Auth | Purpose |
|---|---|---|
| `integrations-oauth-start` | JWT | Checks owner/admin membership, creates one-time hashed OAuth state and starts the configured provider flow. WhatsApp returns Embedded Signup v5 config/state to the browser. |
| `integrations-oauth-callback` | Public redirect | Handles TikTok, Instagram Login and Facebook Pages redirect callbacks; consumes state and exchanges codes server-side. |
| `integrations-whatsapp-complete` | JWT | Consumes Embedded Signup state, exchanges Meta's short-lived code server-side, encrypts the Business Integration System User token and attempts WABA webhook subscription. |
| `integrations-facebook-pages` | JWT | Lists available Pages without exposing tokens, lets an owner/admin choose one, encrypts the Page token and attempts Page webhook subscription. |
| `integrations-whatsapp-assets` | JWT | Lists phone numbers belonging to the selected WABA and lets an owner/admin select the phone number. |
| `integrations-token-refresh` | JWT | Refreshes TikTok/Instagram credentials and rotates TikTok refresh tokens. Meta tokens currently require reauthorization. |
| `integrations-disconnect` | JWT | Attempts provider revocation, deletes local encrypted credentials and marks the integration disconnected. |
| `integrations-meta-webhook` | Public signed webhook | Handles Meta verification GET and validates POST payloads using raw-body HMAC-SHA256. Records only message IDs and business routing metadata for connected WhatsApp, Facebook Pages and Instagram accounts. |

Authenticated functions validate the Supabase Auth user and independently check owner/admin membership for the selected business. The browser never receives provider access or refresh tokens.

## Required Supabase Edge Function Secrets

Set secrets in Supabase Dashboard → Edge Functions → Secrets. Never commit them to GitHub, put them in browser code, or paste them into chat.

### Shared
- `INTEGRATION_TOKEN_ENCRYPTION_KEY`: base64 encoding of exactly 32 cryptographically random bytes. Generate with a trusted password manager or local secure random generator. Keep a protected backup; losing this key makes saved provider tokens undecryptable. Key rotation requires a planned decrypt/re-encrypt migration.
- `APP_ORIGIN`: exact deployed OmniBiz browser origin, currently `https://omnibiz-platform.philipssamuel127.workers.dev`.

The functions read `SUPABASE_URL` and either the legacy `SUPABASE_SERVICE_ROLE_KEY` or the current `SUPABASE_SECRET_KEYS.default` from the Supabase Edge Function environment. Never expose the server key.

### TikTok
- `TIKTOK_CLIENT_KEY`
- `TIKTOK_CLIENT_SECRET`
- `TIKTOK_REDIRECT_URI` — `https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-oauth-callback`

Register the exact callback URI in TikTok Developer Portal and enable Login Kit plus Content Posting API. The app requests `user.info.basic`, `video.publish` and `video.upload`. TikTok requires creator-info UI, privacy selection, preview and explicit consent before Direct Post. Unaudited clients are restricted to private visibility. OmniBiz currently supports authorization/token refresh plus the existing manual share workflow; automatic media upload/Direct Post is not enabled.

### Instagram Login
- `INSTAGRAM_APP_ID`
- `INSTAGRAM_APP_SECRET`
- `INSTAGRAM_REDIRECT_URI` — same exact callback URL above.

Configure Instagram API with Instagram Login and the matching redirect URI. This is for eligible Instagram Professional accounts, not personal accounts. App Review/Advanced Access is required for third-party business accounts and relevant permissions.

### Facebook Pages
- `META_APP_ID`
- `META_APP_SECRET`
- `META_REDIRECT_URI` — same exact callback URL above.
- `META_GRAPH_API_VERSION` — optional; defaults to `v26.0`.

Configure Facebook Login for Business, the Page permissions requested by the app, the exact callback URI, and the Meta webhook product. The callback authorizes the Facebook user; OmniBiz then lists available Pages and allows the owner/admin to select one. The Page token is encrypted server-side. The function attempts to subscribe the Page to message/postback webhook fields.

### WhatsApp Business Platform — Embedded Signup v5
- `META_APP_ID`
- `META_APP_SECRET`
- `META_EMBEDDED_SIGNUP_CONFIG_ID` — Facebook Login for Business configuration using WhatsApp Embedded Signup v5.
- `META_GRAPH_API_VERSION` — optional; defaults to `v26.0`.
- `META_WEBHOOK_VERIFY_TOKEN`

WhatsApp uses the Facebook JavaScript SDK popup, not a redirect to the normal Facebook Login dialog:
1. OmniBiz prepares a short-lived one-time state for the selected business.
2. The browser loads the Facebook SDK and launches `FB.login` with `config_id`, `response_type: "code"`, `override_default_response_type: true`, and `extras: { version: "v5" }`.
3. Meta returns the short-lived authorization code through the SDK callback and the selected WhatsApp assets through a separate `WA_EMBEDDED_SIGNUP` `postMessage` event. The browser correlates the two channels.
4. The browser sends code + state + WABA/messaging-account ID + phone-number ID to the authenticated `integrations-whatsapp-complete` function.
5. The server consumes state once, exchanges the code using the Meta App Secret, encrypts the Business Integration System User token and attempts `/{WABA_ID}/subscribed_apps`.
6. If a phone-number ID is not supplied, the owner/admin can select a phone number using `integrations-whatsapp-assets`.

A regular Facebook OAuth redirect is not a substitute for Embedded Signup. Meta Tech Provider/App Review and Advanced Access requirements apply. The Meta webhook endpoint must be configured in the Meta App Dashboard and the `whatsapp_business_account` object subscribed to `messages`.

### Webhook
- Meta webhook URL: `https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-meta-webhook`
- Set the exact same verification string in Meta's Webhooks configuration and `META_WEBHOOK_VERIFY_TOKEN`.
- `META_APP_SECRET` is used to validate `X-Hub-Signature-256` against the raw request body.
- Subscribe only to fields used by the approved features. The endpoint records provider message IDs and routing metadata only. It does not store message text, sender IDs, phone numbers, media URLs or raw payloads, and it does not yet create a customer inbox or send automated replies.

## Current functional boundaries

- Instagram: OAuth exchange, encrypted token storage and token refresh are deployed. Real account test, webhook configuration and Meta review remain.
- Facebook Pages: OAuth exchange, encrypted user token, Page listing/selection, Page token storage and webhook subscription attempt are deployed. Real Page test and Meta review remain.
- WhatsApp Business: Embedded Signup v5 client/server flow, encrypted token storage, WABA/phone selection and webhook subscription attempt are deployed. No Meta app/config is connected yet; real signup/webhook tests remain.
- TikTok: OAuth exchange, encrypted access/refresh token storage and refresh-token rotation are deployed. Manual share is available; automatic Direct Post is not enabled pending TikTok audit and a complete consent/upload/status workflow.
- Meta webhook: validates signatures and records minimal message event IDs for connected WhatsApp, Page and Instagram accounts. It is not an inbox.
- Regular WhatsApp: manual `wa.me` handoff only; no API, private inbox access or automated send.
- Shopify, Google Drive and Stripe: still planned; provider-specific OAuth is not implemented in this phase.

## Callback URLs

Redirect callback for TikTok, Instagram and Facebook Pages:
`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-oauth-callback`

WhatsApp Embedded Signup code exchange (POST, authenticated):
`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-whatsapp-complete`

Meta webhook:
`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-meta-webhook`

## Release checks still required
1. Configure provider app credentials and the shared encryption key; do not send secret values in chat.
2. Test owner/admin allow and staff/viewer deny across two businesses.
3. Verify state expiry, replay, provider mismatch, redirect mismatch and callback error handling.
4. Confirm tokens are ciphertext at rest and never appear in browser responses or logs.
5. Test refresh and revocation using provider test accounts.
6. Complete Meta App Review and TikTok audit before public production features.
7. Verify webhook subscriptions and duplicate event handling using test accounts.
8. Verify GitHub CI, GitHub Pages/Cloudflare deployment and physical mobile behavior.

This is an implementation preview, not production approval for social messaging or publishing.
