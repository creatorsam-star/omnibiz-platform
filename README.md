# OmniBiz

OmniBiz is a mobile-friendly business management platform in active development, starting with Nigerian small businesses and NGN currency.

## Current repository features

- Responsive marketing homepage and business dashboard preview.
- Product, order, customer and payment-record modules (currently browser-local demo storage).
- Supabase sign-in and account creation foundation.
- Business workspace creation through a database RPC.
- PostgreSQL schema with row-level security (RLS), tenant membership and business reference checks.
- Setup page with a safe connection check.

## Connect Supabase

1. Create a Supabase project.
2. Open `supabase-config.js` and add your Project URL and publishable key (or legacy anon key).
3. In the Supabase SQL Editor, run the complete `supabase/schema.sql` file.
4. Open `setup.html` and use **Check again**.
5. Open `auth.html` to create an account. If email confirmation is enabled, confirm the email and then sign in; the app will finish creating the business workspace.

Only the Project URL and publishable/anon key may be used in browser code. Never commit a database password, service_role key, secret key, payment-provider secret, OTP or user credential. RLS must remain enabled.

## Current limitations — important

- Products, orders, customers, payment records and dashboard figures still use browser localStorage. They are not cloud-synchronised, backed up or shared across devices yet.
- Supabase authentication and business-workspace creation are a foundation, not a completed multi-tenant production release.
- No live card or bank-transfer collection, bank connection or automatic payment verification is implemented.
- Payment records are manual bookkeeping entries, not evidence that a transfer or card payment settled.
- Do not enter card numbers, PINs, passwords, OTPs or banking login details.
- Before real customer data is used, complete cloud CRUD integration, security testing, backup planning, error handling and deployment checks.

## Development roadmap

1. Responsive frontend modules — prototype completed.
2. Supabase account and tenant database foundation — implemented; requires project configuration and SQL setup.
3. Cloud-backed products, customers, orders and dashboard.
4. Verified payment-provider checkout and server-side webhooks, subject to provider availability and merchant approval.
5. Optional WhatsApp, Instagram, Facebook, Shopify, Google Drive and other supported integrations.
6. Automated tests, production deployment, backups and monitoring.

## Cost approach

The project is being developed with free tools and free tiers wherever possible. Production may still incur hosting, database, payment-processing, messaging, API, domain and AI costs. Confirm provider pricing and limits before launch.

## Status

Early development preview. Not production-ready and not yet suitable for confidential or regulated customer data.
