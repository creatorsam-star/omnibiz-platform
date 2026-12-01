# Social integrations implementation plan

Status: the regular WhatsApp customer click-to-chat action is implemented in code; browser/device QA is pending. No provider account is connected and no OAuth credentials or webhooks are configured.

## Product tracks

### 1. Regular WhatsApp (no Business API)
Purpose: let a merchant contact a customer using the WhatsApp app already installed on their phone.

Initial implementation:
- Customer profile click-to-chat action has been added in `customers.html` / `customers.js`. It normalizes Nigerian 11-digit numbers to the 234 country code and accepts international numbers, then opens a `https://wa.me/<number>` link. Browser/device QA is still pending.
- Next: add the same user-initiated handoff to order details after confirming the order/customer data model.
- Offer a short, editable prefilled message containing only the relevant order reference or customer-service prompt.
- Let the user review and send inside WhatsApp. Never send in the background.
- Do not request WhatsApp credentials, read private chats, sync the inbox, or claim delivery/read receipts.

This track is lightweight and does not require WhatsApp Business Platform access. It is a click-to-chat handoff, not a full account integration.

### 2. WhatsApp Business Platform (Cloud API)
Purpose: approved business messaging and inbound webhook events.

Required later:
- Meta developer app and WhatsApp Business Platform product.
- Business portfolio/WABA and phone-number registration.
- OAuth or business authorization, least-privilege permissions, webhook verification and signature checks.
- Server-side credential storage, token encryption/rotation, disconnect and deletion flows.
- Template approval and opt-in tracking for business-initiated messages.
- Respect WhatsApp pricing, messaging windows, quality limits and regional availability.

Never send marketing or transactional messages without the required consent, template, and policy basis.

Official overview: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview

### 3. Instagram
Purpose: connect eligible Instagram Professional accounts for supported customer messaging and account workflows.

Required later:
- Eligible Professional account and required Meta/Page linkage for the selected API path.
- Meta app, permissions, app review and business verification where required.
- Webhook subscriptions, token lifecycle, least-privilege access and message-window enforcement.
- Do not promise personal-account inbox access or unrestricted publishing.

Official Meta reference: https://developers.facebook.com/docs/graph-api/reference/page/conversations

### 4. Facebook Pages
Purpose: connect a Page for authorized Page data and customer conversations.

Required later:
- Page admin/task access and Page access token.
- Request only permissions required by the selected feature.
- App review and business verification where applicable.
- Webhook verification, token revocation and disconnect support.

Official Meta reference: https://developers.facebook.com/docs/graph-api/reference/page/conversations

### 5. TikTok
Purpose: give merchants a compliant way to share their own original content and, if approved, publish directly.

Implementation stages:
1. Start with a safe manual handoff: export/download a finished campaign asset and open TikTok for the user to post it themselves.
2. Add TikTok Login Kit / Content Posting API only after registering an app, configuring redirect URLs, requesting approved scopes, and completing review.
3. Direct Post requires the `video.publish` scope and user authorization. TikTok states unaudited clients are restricted to private-viewing posts; an audit is required to remove that restriction. API quotas and creator caps also apply.
4. Respect TikTok's UX, consent, originality and content-sharing guidelines. Do not add OmniBiz watermarks to content sent through the Content Posting API.

Official references:
- Get started: https://developers.tiktok.com/docs/en/content-posting-api-get-started
- Direct Post: https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post
- Content sharing guidelines: https://developers.tiktok.com/docs/en/content-sharing-guidelines
- App review: https://developers.tiktok.com/docs/en/app-review-guidelines

## Shared security architecture before any live OAuth integration

- Keep provider client secrets and access/refresh tokens server-side only. Never place them in HTML, JavaScript bundles, URLs, logs, or chat.
- Use short-lived, one-time OAuth state values bound to the signed-in user and business; validate redirect URI and callback state.
- Encrypt tokens at rest using a server-side secret; scope every integration row to a business and enforce RLS plus server-side membership/role checks.
- Record provider, business, connected account identifiers, granted scopes, token expiry, status, and timestamps; never store unnecessary profile or message content.
- Implement token refresh/revocation, disconnect, deletion, webhook signature verification, replay protection, rate limiting and audit logs.
- Treat webhook payloads as untrusted input; validate provider signatures and deduplicate event IDs.
- Add explicit owner/admin authorization and cross-business isolation tests before launch.
- Keep optional providers disabled until credentials, app review, end-to-end tests and cost review are complete.

## Delivery order

1. Regular WhatsApp click-to-chat handoff (no credentials; user reviews and sends).
2. TikTok manual share handoff (no API credentials): marketing campaign cards can copy the saved caption and open TikTok's upload page; the merchant must select media, review the post and publish inside TikTok. This does not upload media or publish automatically.
3. Shared integration database model and secure OAuth/webhook foundation.
4. Meta WhatsApp Business Cloud API.
5. Instagram and Facebook Pages.
6. TikTok API publishing after app approval and audit.
7. Shopify, Google Drive and any additional payment provider.

## Cost and launch notes

The plan prioritizes user-initiated handoffs that can be built without paid messaging/API usage. Business messaging, hosting, storage, verification, and provider usage may incur costs. Do not enable paid or automated actions by default. All connections remain marked Planned until a real provider authorization and end-to-end test succeeds.
