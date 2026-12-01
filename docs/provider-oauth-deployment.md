# OmniBiz provider OAuth deployment and setup

## Deployed server functions

All function URLs use:
`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/<function-name>`

| Function | Auth mode | Purpose |
|---|---|---|
| `integrations-oauth-start` | JWT required | Verifies signed-in user + owner/admin membership, creates short-lived hashed OAuth state and redirects to a configured provider |
| `integrations-oauth-callback` | Public redirect callback | Consumes state once, exchanges TikTok/Instagram/Facebook authorization codes server-side and stores tokens encrypted |
| `integrations-whatsapp-complete` | JWT required | Consumes Embedded Signup state, exchanges the short-lived Meta code server-side, stores the Business Integration System User token encrypted and subscribes the WABA webhook |
| `integrations-disconnect` | JWT required | Attempts provider revocation, deletes local credentials and marks integration disconnected |
| `integrations-token-refresh` | JWT required | Refreshes TikTok/Instagram tokens and rotates TikTok refresh tokens; Meta tokens currently require reauthorization when expired |
| `integrations-token-refresh` | JWT required | Refreshes TikTok/Instagram tokens and rotates TikTok refresh tokens |
| `integrations-facebook-pages` | JWT required | Lists available Facebook Pages without exposing access tokens and lets an owner/admin select one |
| `integrations-whatsapp-assets` | JWT required | Lists available Meta businesses/WABAs/phone numbers after Embedded Signup and lets an owner/admin select a phone number |
| `integrations-whatsapp-assets` | JWT required | Lists Meta businesses/WABAs/phone numbers after Embedded Signup and lets an owner/admin select the phone number |
| `integrations-meta-webhook` | Public signed webhook | Meta webhook verification GET and raw-body HMAC-SHA256 verification POST |

Every authenticated function checks the user's Supabase Auth identity and independently verifies owner/admin membership in the target business. The browser never receives a provider access token or refresh token. Disconnect attempts provider-side revocation and always deletes local encrypted credentials; Meta token refresh is not automatic yet, so expired Meta connections must be reauthorized.

## Required Supabase Edge Function Secrets

Set secrets in Supabase Dashboard → Edge Functions → Secrets. Never commit them to GitHub, put them in HTML/JS, or paste them into a public issue.

### Required for any provider OAuth
- `INTEGRATION_TOKEN_ENCRYPTION_KEY`: base64 encoding of exactly 32 cryptographically random bytes. Generate with a trusted password manager or local secure random generator. Keep a protected backup; losing this key makes stored tokens undecryptable. Rotating it requires decrypt/re-encrypt migration with a planned key-version rollout.
- `APP_ORIGIN`: exact browser origin allowed by the Edge Function CORS headers, e.g. the deployed OmniBiz app origin.

Supabase project URL and server key are read from the platform environment (`SUPABASE_URL` and either legacy `SUPABASE_SERVICE_ROLE_KEY` or the current `SUPABASE_SECRET_KEYS.default`). Never expose the server key.

### TikTok
- `TIKTOK_CLIENT_KEY`
- `TIKTOK_CLIENT_SECRET`
- `TIKTOK_REDIRECT_URI` — exactly `https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-oauth-callback`

Register that exact callback URI in the TikTok developer portal and enable Login Kit plus Content Posting API. Request scopes required by the app. Public Direct Post requires TikTok's audit; unaudited clients are restricted to private visibility. No automatic video upload/publishing UI is enabled yet.

### Instagram Login
- `INSTAGRAM_APP_ID`
- `INSTAGRAM_APP_SECRET`
- `INSTAGRAM_REDIRECT_URI` — same exact callback URL above.

Configure Instagram API with Instagram Login and the matching redirect URI. This flow is for eligible Instagram Professional accounts, not personal accounts. App Review/Advanced Access is required for use with other businesses' accounts as applicable.

### Facebook Pages
- `META_APP_ID`
- `META_APP_SECRET`
- `META_REDIRECT_URI` — same exact callback URL above.
- `META_GRAPH_API_VERSION` — optional; defaults to `v24.0`.

Configure Facebook Login, Pages permissions and the callback URI. The callback first authorizes the Facebook user; OmniBiz then offers Page selection. The selected Page access token is encrypted and stored server-side.

### WhatsApp Business Platform
- `META_APP_ID`
- `META_APP_SECRET`
- `META_REDIRECT_URI`
- `META_GRAPH_API_VERSION`
- `META_EMBEDDED_SIGNUP_CONFIG_ID`
- `META_WEBHOOK_VERIFY_TOKEN`

WhatsApp Business onboarding is deliberately disabled in the UI until Meta Embedded Signup configuration exists. A normal Facebook OAuth grant is not sufficient to connect a WABA and phone number. WhatsApp uses Meta Embedded Signup v5 in the Facebook JavaScript SDK, not a redirect to the normal Facebook Login dialog. The browser receives the one-time code and the selected WABA/phone identifiers through separate SDK callback and `postMessage` channels; the client waits for both and sends the code/state/asset IDs to `integrations-whatsapp-complete`. The function exchanges the code server-side, stores the Business Integration System User token encrypted, subscribes the WABA, and uses `integrations-whatsapp-assets` for phone selection when needed. The Meta webhook verifies raw-body HMAC signatures and records only message IDs plus business routing metadata for WhatsApp, Instagram and Facebook Pages. It deliberately does not store message bodies, sender IDs, phone numbers, media URLs or raw payloads, and it does not yet create a customer inbox or send automated replies.

## Current functional boundaries

- Instagram: OAuth exchange and token encryption are deployed. A real app/account test and Meta review are still required.
- TikTok: OAuth exchange, encrypted access/refresh tokens and refresh-token rotation are deployed. The Direct Post workflow (creator info, explicit post preview/consent, media upload and status polling) is not yet enabled. Manual sharing remains available.
- Facebook Pages: OAuth exchange and encrypted user token are deployed; Page listing/selection is deployed. A real Page test and required Meta permission review are still required.
- WhatsApp Business: Embedded Signup v5 client/server flow, WABA phone-number selection, encrypted token storage and WABA webhook subscription attempt are deployed. No Meta app/config is connected yet; real signup, webhook and messaging tests remain required.
- Meta webhook: validates handshake and HMAC signatures but intentionally does not yet process customer messages.
- Shopify, Google Drive and Stripe: remain planned and have no OAuth flows yet.
- Regular WhatsApp: manual `wa.me` handoff only; no API, private inbox access or automated sending.

## Callback and webhook URLs

OAuth callback:
`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-oauth-callback`

Meta webhook:
`https://lakgfnhuucajpmcbaioz.supabase.co/functions/v1/integrations-meta-webhook`

Set the Meta webhook verify token to the exact value stored in `META_WEBHOOK_VERIFY_TOKEN`. In the Meta App Dashboard, subscribe the `whatsapp_business_account` object to `messages`; subscribe Page and Instagram objects to only the message fields needed. The endpoint verifies HMAC signatures and records IDs only; no inbox or outbound send feature is enabled.

## Release checks still required
1. Configure secrets and provider apps; do not send secret values in chat.
2. Test owner/admin allow and staff/viewer deny for two separate businesses.
3. Verify OAuth state replay, expiry, provider mismatch, redirect mismatch and callback error handling.
4. Confirm ciphertext is stored and no token appears in browser responses or logs.
5. Test token refresh and revocation using provider test accounts.
6. Complete Meta App Review and TikTok audit before public production features.
7. Route and deduplicate webhook events only after Page/WABA/Instagram assets are selected.
8. Verify GitHub CI, Pages/Cloudflare deployment and physical mobile behavior.

This is an implementation preview, not production approval for social messaging or publishing.
