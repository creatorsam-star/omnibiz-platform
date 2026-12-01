# Social integrations implementation plan

Status: regular WhatsApp click-to-chat and TikTok manual-share handoffs are implemented. OAuth start/callback, encrypted token storage, refresh/disconnect, Meta Page selection, WhatsApp Embedded Signup v5 and signed Meta webhook functions are deployed. No provider account is connected yet; app secrets, review and end-to-end tests remain.

## 1. Regular WhatsApp — available manual handoff
- Customer-profile click-to-chat normalizes Nigerian 11-digit numbers to country code 234 and accepts international numbers, then opens `https://wa.me/<number>`.
- The user reviews the prefilled message and manually sends it in WhatsApp.
- No WhatsApp Business API credentials are required. This does not read chats, synchronize an inbox, send in the background, or provide delivery/read receipts.
- Next QA: test Nigerian/international, missing/invalid numbers, Android WhatsApp installed/not installed, and browser fallback. Add an order-level handoff only after confirming the customer/order data model.

## 2. WhatsApp Business Platform — Embedded Signup v5 flow deployed; provider configuration and tests pending
- Use Meta's WhatsApp Business Platform Cloud API, not the regular WhatsApp app.
- For merchant onboarding, evaluate Meta Embedded Signup. Meta's current partner onboarding material calls for App Review and Advanced Access to `business_management` and `whatsapp_business_management`; messaging use also needs `whatsapp_business_messaging`.
- Required assets and steps include a Meta developer app, business portfolio, WhatsApp Business Account (WABA), registered phone number, webhook subscriptions, customer opt-in, approved templates where required, token lifecycle management and policy-compliant messaging windows.
- Store tokens only as server-side encrypted ciphertext; never in public metadata, browser storage, URLs or logs.
- Do not enable outbound messaging until opt-in, templates, pricing and policy controls are implemented and tested.

Official references:
- https://developers.facebook.com/documentation/business-messaging/whatsapp/overview
- https://developers.facebook.com/docs/whatsapp/solution-providers/app-review/sample-submission/
- https://www.postman.com/meta/whatsapp-business-platform/documentation/du6gzjv/embedded-signup

## 3. Instagram — planned professional-account API
Choose the correct API path for the feature:
- Instagram API with Instagram Login supports eligible Instagram Professional accounts without requiring a linked Facebook Page. Permissions include `instagram_business_basic`, `instagram_business_content_publishing`, `instagram_business_manage_comments`, and `instagram_business_manage_messages`.
- Instagram messaging through the Facebook Login/Page path uses Page-linked professional accounts and permissions such as `instagram_manage_messages`, `instagram_basic`, and `pages_manage_metadata`; conversation access has additional requirements.
- Do not promise personal-account inbox access or unrestricted publishing. Request only permissions needed for the first feature and complete App Review/business verification where required.
- Implement webhook subscriptions, signature verification, replay protection, token refresh/revocation and disconnect before enabling inbox features.

Official references:
- https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/
- https://developers.facebook.com/documentation/business-messaging/instagram-messaging/
- https://developers.facebook.com/docs/graph-api/reference/page/conversations/

## 4. Facebook Pages — planned
- Connect only Pages for which the authorizing person has the required Page task/role.
- Request only permissions needed for the selected feature; Page conversations require Page access tokens and specific messaging/metadata permissions.
- Subscribe only to needed webhook fields. Meta webhook endpoints must answer verification requests and validate `X-Hub-Signature-256` on event POSTs.
- App Review and relevant permissions are required before using other businesses' data in Live mode.

Official references:
- https://developers.facebook.com/docs/graph-api/reference/page/conversations/
- https://developers.facebook.com/docs/graph-api/webhooks/getting-started/
- https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages/

## 5. TikTok — manual share now, API only after approval
Current repository workflow:
- Campaign cards can copy the saved caption and open TikTok's upload page.
- The merchant chooses media, reviews it and publishes inside TikTok.
- This does not upload media, access a TikTok account, or publish automatically.

Future Content Posting API requirements:
- Register a TikTok developer app, add Content Posting API, configure redirect URLs, obtain required scopes and user authorization.
- Direct Post requires `video.publish` and user authorization. The app must query creator information, show TikTok's available privacy options, preview content and obtain explicit consent before upload.
- TikTok's current guidelines say unaudited clients are restricted to private viewing; an audit is required before public posting is enabled. Unaudited clients are also limited to five users posting in a 24-hour window, and creator/post caps apply.
- Content must not carry unwanted promotional watermarks/logos; support user control and post-status tracking.
- Until review/audit and end-to-end tests pass, keep manual share as the supported workflow.

Official references:
- https://developers.tiktok.com/docs/en/content-posting-api-get-started
- https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post
- https://developers.tiktok.com/docs/en/content-sharing-guidelines
- https://developers.tiktok.com/docs/en/getting-started-faq/

## Shared security architecture — required before live OAuth
1. Authenticated owner/admin starts a connection for a specific business; server independently verifies membership and role.
2. Generate a cryptographically random, one-time OAuth state, bind it to user + business + provider + exact redirect URI, store only its hash, and expire it quickly. Consume it atomically on callback to prevent replay/CSRF.
3. Keep provider client IDs/secrets in Supabase Edge Function Secrets. Never put secrets or provider tokens in HTML, browser JS, localStorage, URLs, logs or `business_integrations.metadata`.
4. Encrypt per-business access/refresh tokens at rest using authenticated encryption (AES-GCM) with a dedicated key stored only in Edge Function Secrets. Store ciphertext, IV, key version and expiry in a server-only table. Do not use the browser-facing integration metadata table for credentials.
5. Validate provider token responses, granted scopes, account identifiers and expiry before marking the integration connected. Never let the browser set connected status or scopes.
6. Implement refresh, revocation, disconnect and deletion; remove credentials and invalidate the connection record.
7. Verify webhook signatures against the raw request body, validate timestamps where supported, deduplicate event IDs, rate-limit, and retain minimal audit metadata.
8. Test two users/two businesses and owner/admin/staff/viewer allow/deny cases before enabling any provider.

## Delivery order
1. Finish regular WhatsApp device QA and add order-level handoff.
2. Keep TikTok manual share available and test it on mobile.
3. Complete server-only credential storage and OAuth state handling.
4. Meta: WhatsApp Embedded Signup/Cloud API, then Instagram and Facebook Pages using the correct account-specific API paths.
5. TikTok OAuth/Content Posting API only after app review and audit.
6. Shopify, Google Drive and Stripe remain separate provider-specific integrations.

## Cost and release notes
Manual handoffs can be used without paid API usage. Business messaging, provider verification, hosting, storage and usage may incur costs. Keep optional providers disabled until credentials, review, end-to-end tests and cost review are complete. Provider cards remain Planned until real authorization and a successful test have completed.
