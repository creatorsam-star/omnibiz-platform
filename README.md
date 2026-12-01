# OmniBiz

OmniBiz is a mobile-friendly business management platform in active development, starting with Nigerian small businesses and NGN currency.

## Current features

- Responsive marketing homepage, account page and business dashboard.\n- Installable Progressive Web App (PWA) foundation with an app manifest, custom icon and offline shell caching for static pages. Cloud actions still require an internet connection.
- Supabase email/password sign-in and account creation foundation.
- Business workspace creation through a database RPC.
- Cloud-backed product, customer, order and payment-bookkeeping records for signed-in users.
- CSV exports for products, orders, customers, payment records and the seven-day sales report.
- Printable order receipts for cloud orders and local demo orders, with a clear notice that an order receipt is not proof of verified payment.\n- Product stock controls (+/−), prevention of negative quantities, and low-stock warnings (default threshold: 5).\n- Supabase order-fulfilment migration deducts linked product stock once when an order is completed and blocks completion when stock is insufficient. The order must match a saved product by name to link its inventory.
- Local browser demo fallback when no Supabase session is active.
- PostgreSQL schema with row-level security (RLS), tenant membership and business-reference checks.

## Connect Supabase

1. Create a Supabase project.
2. Add the Project URL and publishable key (or legacy anon key) to `supabase-config.js`.
3. In the Supabase SQL Editor, run the complete `supabase/schema.sql` file.
4. Open `setup.html` and select **Check again**.
6. Open `auth.html` to create an account. If email confirmation is enabled, confirm the email and then sign in.

Only the Project URL and publishable/anon key may be used in browser code. Never commit a database password, service_role key, secret key, payment-provider secret, OTP or user credential. Keep RLS enabled.

## Cloud data behaviour

- Signed-in users with a configured project and an existing business workspace read and write products, customers, orders and payment bookkeeping records in Supabase.
- The dashboard loads its totals from the signed-in user's workspace.
- When no valid session is present, the modules use local browser demo storage.
- Existing local demo records are not automatically migrated into Supabase. Export/copy and migration tooling must be added before users rely on old local records.
- The current workspace selector loads the first business returned for the signed-in user. Multi-business switching and team invitations are future work.
- Payment entries are manual bookkeeping records only. They are not proof that money was received.

## Security hardening

The connected Supabase project has the initial schema, `security-hardening.sql`, `stock-management.sql` and `inventory-fulfilment.sql` applied. Trigger-only function execute privileges have also been revoked. Future schema changes must be applied as reviewed migrations.

## Important limitations

- This is an early development build, not a production-ready service. Do not store confidential, regulated or high-risk customer information yet.
- No live card or bank-transfer collection, bank connection, automatic payment verification or settlement reconciliation is implemented. Receipts are printable order summaries only.
- Cloud sync depends on correct project configuration, schema installation, email authentication settings and RLS.
- Before real customer data is used, complete automated tests, deeper RLS/security review, backups, data export, audit logs, rate limits, error handling and production deployment checks.
- Do not enter card numbers, PINs, passwords, OTPs or banking login details.

## Development roadmap

1. Responsive frontend modules — prototype completed.
2. Supabase account and tenant database foundation — implemented.
3. Cloud CRUD for products, customers, orders, payment bookkeeping and dashboard — initial integration implemented; requires end-to-end testing.
4. Profile and business settings — initial page implemented; requires end-to-end testing.
5. Verified payment-provider checkout and server-side webhooks, subject to provider availability and merchant approval.
6. Optional WhatsApp, Instagram, Facebook, Shopify, Google Drive and other supported integrations.
7. Automated tests, production deployment, backups, monitoring and multi-business/team support.

## Deployment\n\n- A GitHub Actions workflow now deploys the static site to GitHub Pages on pushes to `main`. In repository Settings → Pages, set the build/deployment source to **GitHub Actions** if it is not already selected. The first deployment must complete before the app can be installed from its HTTPS address.\n\n## Cost approach

The project is being developed with free tools and free tiers wherever possible. Production may still incur hosting, database, payment-processing, messaging, API, domain and AI costs. Confirm provider pricing and limits before launch.

## Status

Early development preview. Not yet production-ready.
