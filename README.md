# OmniBiz

OmniBiz is a mobile-friendly business management platform for small businesses, starting with Nigeria and NGN.

## Current features

- Responsive website and mobile dashboard with business reports and analytics (revenue, order statuses, product sales, payment methods and CSV export); dashboard shows estimated inventory value only for products with known unit costs.
- Workspace team management with email-bound, seven-day invitation links and owner/admin/staff/viewer roles, plus a workspace switcher for people who belong to multiple businesses.
- Supabase email/password authentication, business workspaces and self-service password reset. Customer email magic-link accounts provide order history and loyalty points.
- Cloud-backed products, customers, orders and payment bookkeeping.
- Paystack checkout-link initialization for card and bank transfer, with signed webhook verification (test credentials and end-to-end tests still required).
- Public storefront with product catalogue, product categories, discount codes and moderated verified-purchase reviews. Customer accounts use email magic links, order history and loyalty points awarded automatically for verified payments.
- Product stock adjustments, low-stock alerts and CSV exports.
- Order receipts and seven-day completed-sales reporting; customers can receive an itemised payment receipt by email after server-side Paystack verification.
- Atomic storefront stock reservations, 30-minute expiry and release on cancellation, with stock movement audit trail.
- Delivery management with courier assignment, tracking codes and public order progress; free WhatsApp click-to-chat updates.
- Business email alerts for new orders and verified payments, plus customer email updates when orders are dispatched or delivered. Notification history is recorded; configure `BREVO_API_KEY` and `BREVO_FROM_EMAIL` in Supabase Edge Function secrets to activate delivery.
- AI Studio interface for social captions, product descriptions, advert copy and customer emails, connected to a secure credit-metered Edge Function. Provider credentials are not committed; configure an OpenAI-compatible endpoint and key in Supabase Function Secrets before enabling generation. Failed provider requests trigger an idempotent credit refund.
- Internal customer support inbox with ticket priority, status tracking, customer association and team replies.
- Installable Progressive Web App foundation with an app manifest, app icon and offline caching for static app pages.
- Local browser demo mode when no signed-in cloud session is available.

## Supabase connection

The repository is already configured with the OmniBiz Supabase project URL and a browser-safe publishable key in `supabase-config.js`. The key is intended for frontend use; Row-Level Security (RLS) protects business records.

The following database SQL modules have been applied to the connected project:
- `supabase/schema.sql`
- `supabase/security-hardening.sql`
- `supabase/stock-management.sql`
- `supabase/inventory-fulfilment.sql`
- `supabase/storefront-foundation.sql`
- `supabase/storefront-stock-reservations.sql`
- `supabase/delivery-management.sql`
- `supabase/team-invitations.sql`
- `supabase/notification-preferences.sql`
- `supabase/support-inbox.sql`
- `supabase/expenses.sql`
- `supabase/customer-accounts-loyalty-reviews.sql`\n- `supabase/product-cost-tracking.sql`
- Follow-up migrations restricting direct execution of trigger-only functions.

All public application tables have RLS enabled, including private team invitations, notification records, support tickets and stock reservations.

## Getting started

1. Open `auth.html` to create a business account or sign in. Customers can use `customer-portal.html` to request a secure email sign-in link after placing an order with the same email address.
2. If email confirmation is enabled, confirm the message sent by Supabase, then return and sign in.
3. Open `dashboard.html` to manage the business workspace.
4. Use `setup.html` to check the cloud connection.

For the Cloudflare Worker deployment, set the Supabase Auth Site URL to `https://omnibiz-platform.philipssamuel127.workers.dev` and add that exact origin plus `https://omnibiz-platform.philipssamuel127.workers.dev/auth.html` to the allowed Redirect URLs. The signup flow requests `auth.html` as its email-confirmation destination. Until these URLs are added in Supabase Dashboard → Authentication → URL Configuration, email confirmation may redirect to the wrong site or be rejected.

## Deployment

The GitHub repository is connected to Cloudflare Workers for static asset hosting. The deployment URL is `https://omnibiz-platform.philipssamuel127.workers.dev`. The committed `wrangler.jsonc` defines the static asset directory; pushes to `main` should trigger the Cloudflare deployment configured in the Cloudflare dashboard. GitHub Pages workflow remains available as a fallback.

## Important limitations

- This is an early development build, not production-ready. Complete end-to-end testing and a deeper security review before storing real customer data.
- Local demo records are not automatically migrated into the cloud.
- Paystack checkout functions are deployed, but live payment collection is not enabled until the business owner adds Paystack test secrets in Supabase Function Secrets and completes end-to-end tests. Never use live keys before testing and merchant verification.
- The public storefront now supports a cart, customer details, server-side order creation and Paystack checkout redirects. Customers can also use `track-order.html` with their order reference to check order and payment status. The Paystack webhook synchronizes verified payments to the order `processing` state. Dashboard sales analytics now use provider-verified payment timestamps. The public checkout endpoint includes basic per-instance throttling and a honeypot; production deployment still needs durable rate limiting or CAPTCHA. Inventory is now reserved atomically for storefront orders and released on cancellation or after a 30-minute timeout by a scheduled database job. Delivery management now supports courier assignment, tracking codes and public delivery progress. Checkout requires Paystack test secrets and end-to-end verification before use.
- WhatsApp Business API, Instagram, Facebook, Shopify, Google Drive and Stripe integrations are not connected yet. Delivery management includes a free click-to-chat WhatsApp update helper that opens the customer conversation with a prepared message.
- Multi-business switching, team invitations, audit logging, backups, rate limits and production monitoring need further work.
- Never enter card numbers, PINs, passwords, OTPs or banking login details into OmniBiz.

## Cost approach

Development uses free tools and free tiers where possible. Production may still incur hosting, database, domain, payment-processing, messaging and API costs. Confirm provider pricing and usage limits before launch.

## Stage 3 — mobile experience and PWA

The mobile optimisation pass adds a shared responsive layer across all 28 HTML entry points:
- Mobile navigation becomes a horizontally scrollable, touch-friendly navigation rail instead of wrapping into crowded rows.
- Forms collapse to a single-column layout on narrow screens; inputs use a 16px minimum font size to avoid unwanted mobile browser zoom.
- Tables remain horizontally scrollable, focus indicators are visible for keyboard users, and layouts respect device safe-area insets.
- The web app manifest is linked from every page, and the shared mobile bootstrap registers the service worker throughout the app.
- Chromium-based browsers can show an in-app install prompt when the browser signals that OmniBiz is installable. The prompt is not forced, and users can dismiss it.
- The service-worker cache version was incremented and the mobile bootstrap was added to the offline shell.

Offline mode is a convenience cache for previously visited static pages and assets; it does not make cloud database operations, authentication, payment checkout or other network-dependent actions work offline. Actual installability and small-screen behaviour still require a real-device smoke test on Android Chrome and iOS Safari.

## Status

Early development preview.


## Expense tracking
The Expenses workspace records dated business spending by category, payment method, reference and notes. Cloud records are isolated by business using row-level security: owners/admins can edit or delete, while owner/admin/staff can create and all workspace members can read. Local preview mode stores demo expenses in this browser. CSV export and date/category/search filters are included. Apply `supabase/expenses.sql` to provision the table and policies.


## Product cost and profit tracking
Products now support an optional unit purchase cost; blank means unknown, not free. New manually created and storefront order lines save a unit-cost snapshot so later price changes do not rewrite historical cost data. Reports calculate captured product costs, known-cost gross profit and a known-cost result after recorded expenses. Existing historical order lines created before this feature have no cost snapshot and are excluded from captured costs; products without an entered cost remain unknown and are excluded from cost totals. These figures are management estimates, not formal accounting statements.


## Customer insights and mobile dashboard
Customer profiles show order history, total order count, last order date and verified spend linked to that customer's orders. Reports include repeat-customer counts and the highest verified customer spend for the selected period. Customer spend is based on provider-verified payment records only. The dashboard also highlights how many products are at or below their low-stock threshold. These features are included in the static mobile-friendly app shell.


## AI credits and subscription foundation
The database includes a workspace-scoped AI credit wallet and append-only usage ledger. Authenticated workspace members can claim the configured daily allowance once per UTC day and consume credits through an idempotent, balance-checked RPC. Wallet changes are not directly writable by browser clients; service-role access is reserved for trusted billing administration. The current default is a five-credit daily free preview. Paid plan activation, subscription checkout, AI generation, and provider billing webhooks are not enabled yet. Credit values are provisional and must be tuned against real model costs before launch.


## Marketing campaign planner

- `marketing.html` and `marketing.js` provide campaign drafts for WhatsApp, Instagram, Facebook, TikTok, email and other channels.
- Campaigns can be drafted, edited, scheduled as a planning status, marked published, archived, copied, and deleted. Cloud records are stored per workspace in `marketing_campaigns`; local preview records stay in this browser.
- Workspace members can view campaigns; owner/admin/staff roles can create, edit and delete. Row-level security is enabled.
- AI drafting uses the existing `ai-generate-content` Edge Function and one credit per request. Configure `AI_API_URL`, `AI_API_KEY` and `AI_MODEL` in Supabase Function Secrets to enable it.
- WhatsApp opens a prefilled `wa.me` message for the user to review and send. No social platform is automatically published to, and scheduled status is a reminder/planning field rather than an automated publishing job.


## Customer relationship management (CRM)

Customer profiles support editable contact details, internal notes, tags, follow-up date/time and follow-up notes, plus a last-contacted timestamp. The customer list can be filtered by repeat customers, customers with no orders, overdue follow-ups and upcoming follow-ups. Customer search includes tags; CSV export includes CRM fields. Cloud customer updates remain protected by the existing customer-table RLS policies. Local demo CRM data is stored only in this browser. Follow-up dates are reminders in the app; automatic push/email reminders are not yet enabled.


## Advanced order management

The Orders workspace includes searchable order lists and status filters, internal staff notes, an append-only activity timeline for order creation and status changes, and partial-fulfilment records per order line. Database checks prevent cumulative fulfilled quantities from exceeding the ordered quantity. Activity, notes and fulfilment records are workspace-scoped and protected by RLS; only owner/admin/staff can add notes or record fulfilments. Fulfilment records describe dispatch/handover quantities and do not themselves update courier delivery status or trigger stock deduction. Order status completion continues to use the existing inventory fulfilment trigger.


## Inventory and supplier management

The Inventory workspace manages suppliers, one-product purchase orders, stock receipts, manual stock adjustments, reorder thresholds and recent inventory movements. Receiving an ordered purchase order uses a transactional database function to add stock, record the purchase movement and update product unit cost using a weighted average where prior cost is known. Manual stock adjustments require a reason and are recorded in the inventory ledger. Purchase order receipt status is controlled by the secure RPC; browser clients cannot mark orders received directly. The workspace currently requires a signed-in cloud session; local demo inventory writes are not enabled. Historical order deductions remain in the separate stock_movements table, while this page currently lists new purchase and manual adjustment movements.


## Business finance and supplier payments

The Finance workspace summarizes provider-verified customer receipts, recorded expenses, manually recorded supplier payments, net cash movement, outstanding customer order balances, supplier balances based on received purchase orders, and known-cost gross profit estimates. Supplier payments are stored separately from operating expenses: do not record the same supplier payment in both places. Customer receivables exclude manually recorded/unverified payment entries. Supplier payments can be linked to received purchase orders and are validated against the selected supplier and business. This is a management ledger, not bank-feed integration, audited accounting or tax advice. Apply `supabase/finance-accounting.sql` to provision the supplier payment table and policies.


## Subscription and billing foundation

The Plans & Billing page displays a workspace's subscription plan, status, provisional AI allowance, usage counts and billing history. The database provides a public-to-signed-in plan catalogue, one subscription record per business and a workspace-scoped invoice history. Existing and newly created businesses receive the Free plan by default. Browser clients have read-only access to subscription and invoice records; only trusted server-side billing services can change plans or write invoices. Paid plan prices are intentionally unset and upgrade buttons remain disabled until subscription checkout, verified payment webhooks, plan pricing and refund/cancellation handling are completed. No subscription payments are collected in this release. Apply `supabase/subscriptions-billing.sql` to provision the tables and policies.


## Platform owner administration

A restricted, read-only platform overview is available at `platform-admin.html`. It calls `get_platform_admin_overview()`, which checks the authenticated user's UUID against `private.platform_admins` before returning aggregate platform counts. The allowlist table is in a non-exposed `private` schema and is not readable or writable by browser roles. No email, user metadata, or client-side flag grants administrator access.

**Bootstrap is intentionally manual:** after the platform owner has created and verified their account, a project owner must add that account's UUID to `private.platform_admins` using the Supabase SQL editor. Do not expose an admin-bootstrap RPC to public users. The page is read-only; account suspension, refunds, plan overrides and cross-business support actions are not implemented.


## Customer-facing storefront upgrade

The Storefront Manager (`storefront-admin.html`) lets workspace owners/admins configure a public shop slug, store title, tagline, announcement banner, accent colour, HTTPS logo URL, contact phone and visibility. Product categories can be assigned and edited in Products; the public shop builds category filters automatically and supports product search. Public catalogue data is served by the `public-storefront` Edge Function and includes only active, published products and non-sensitive storefront fields. The mobile-friendly shop includes cart quantities, checkout details, discount-code entry and hosted Paystack checkout for NGN. Discount codes support percentage or fixed discounts, minimum order values, expiry dates and maximum uses; validation and usage-limit locking occur server-side. Usage counts increment when a valid code is accepted for checkout, including a checkout that might later be abandoned or fail. Checkout remains dependent on configured Paystack test secrets and end-to-end testing; do not enable live collection before that. Product image uploads and multi-currency checkout are not included in this release; the logo is an HTTPS image URL.

The `supabase/storefront-upgrade.sql` migration has been applied to the connected Supabase project and is committed in the repository. Discount code management is restricted to workspace owners/admins. Public users cannot read discount records or usage counts.


## Customer storefront reviews and account matching

The public storefront displays up to two recent written reviews per product, alongside the aggregate rating. Only reviews approved by the business are returned; review text is rendered as text (not HTML). The customer account service now matches authenticated customer email addresses case-insensitively for account lookup and verified-purchase review submission. Customers can only review their own order items after at least one verified payment, and reviews remain pending until a business owner/admin approves them.


## Latest reliability and database hardening

- Support-ticket INSERT policies wrap `auth.uid()` in a scalar subquery to avoid per-row auth initialisation overhead.
- Broad workspace `FOR ALL` policies were split into INSERT, UPDATE and DELETE policies, leaving each workspace SELECT policy as the single read policy for its table. Existing role checks are preserved, including the purchase-order creator check.
- Database verification confirms all 33 public tables have RLS enabled and the anonymous role has no direct SELECT or INSERT grants on those tables.
- Security, performance and health checks currently report no critical security findings and no performance or health findings. Authenticated `SECURITY DEFINER` RPC warnings remain intentionally protected by in-function authentication and business-role checks; trigger/service-only functions are not executable by authenticated users.
- GitHub Actions now checks browser JavaScript syntax and verifies local scripts, stylesheets, icons, manifests and internal HTML page links. Latest run: **passed** (run ID `46726036119`).



## Public endpoint abuse protection and review privacy

- Public storefront review excerpts are filtered to mask email addresses and phone-like contact details before being returned to visitors. Moderation remains required before publication.
- Public storefront checkout and public order tracking now use a shared, database-backed fixed-window rate limiter instead of per-instance in-memory counters. The Edge Functions hash the connecting IP before sending it to the database; raw IP addresses are not stored in the rate-limit table.
- The `edge_rate_limits` table has RLS enabled and no direct Data API access for anonymous or authenticated users. Only the service role can execute the atomic rate-limit RPC. Expired buckets are pruned opportunistically.
- Limits: 6 checkout attempts per IP per 60-second window; 20 order-status lookups per IP per 60-second window. Database rate-limit failures fail closed with a temporary service error.
- The rate limiter uses fixed windows, so a boundary can allow a burst across adjacent windows. Add CAPTCHA/Turnstile or a dedicated distributed limiter before a high-traffic public launch.


## Customer self-service support

Customers signed into the magic-link customer portal can now open support requests against a business linked to their verified email and reply to their existing requests. Staff can choose whether each reply is customer-visible or an internal note; the portal only returns customer-visible messages. Customer requests are associated with the existing customer profile and authenticated customer account. The customer portal Edge Function performs ownership checks server-side, and customer access to support tables is not granted through the browser Data API.


## Marketplace homepage

The public homepage is a mobile-first, multi-seller product discovery page. It loads published products from enabled OmniBiz storefronts through the `public-marketplace` Supabase Edge Function. Buyers can search product names, descriptions, categories and seller names, filter by category, sort by price, and open the seller's storefront to complete checkout.


## Stage 6 — marketplace quality and operational readiness

- Buyer dispute opening, evidence uploads and seller replies now share tested validation rules for order references, private confirmation tokens, allowed categories, message lengths and evidence file signatures.
- Deno regression tests cover the shared dispute/evidence validation rules and run in GitHub Actions.
- Cloudflare deployment smoke tests now call the public marketplace API and verify the products/categories response shape in addition to the homepage and PWA manifest.
- See [Stage 6 marketplace quality and readiness](docs/stage6-marketplace-quality-readiness.md) for implementation details and remaining production gates.
- Stage 6 does not enable live payments or certify production readiness; test credentials, webhook setup, real-account buyer/seller acceptance tests, backups, support ownership and policy reviews remain release gates.


## Buyer and seller inbox

Private order messaging and in-app order/payment/delivery notifications are available separately from the existing customer-care Support Inbox. See [the inbox implementation notes](docs/buyer-seller-inbox.md).
