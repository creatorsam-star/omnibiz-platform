# OmniBiz launch readiness

Last reviewed: 2026-12-01

## Current state

OmniBiz is a feature-complete development preview, not yet a production-verified service.

### Verified
- GitHub validation workflow passed on commit `50a9edc51645df2c81f0adf1646dd477763409bf`.
- GitHub Pages deployment workflow passed on the same commit.
- Supabase project is active.
- Supabase database invariants passed: public base tables have RLS, anon has no direct table privileges, anon cannot execute public functions, and public foreign-key columns have supporting indexes.
- Supabase reports no critical issues in the current security/performance/health checks.
- The 16 authenticated-callable SECURITY DEFINER RPCs were catalog-audited: they all reference the authenticated user context; business-scoped operations apply membership/role checks, while invitation acceptance validates a one-time token and matching signed-in email. Helper functions and admin-only operations still require real two-account negative testing before production.

### Deferred by owner
- Paystack merchant connection and end-to-end checkout/webhook test. Do not enable live payments until the merchant account, test checkout, signed webhook round trip, amount/currency verification and refund handling have been tested.
- Paystack webhook signing secret setup is intentionally postponed.

### Still required before public production launch
1. Create two separate test users and two businesses; verify cross-business data access is denied for every major module.
2. Exercise sign-up, email confirmation, sign-in, password reset, sign-out, session expiry and account deletion.
3. Run role-based allow/deny tests for owner, admin, staff and viewer against the privileged RPCs and team-management screens.
4. Verify the current Cloudflare Worker deployment at the configured Worker URL. The latest successful GitHub workflow deploys GitHub Pages; it does not prove that Cloudflare has the latest build.
5. Test the PWA on physical Android and iOS devices, including install, offline fallback and update behavior.
6. Configure and test optional providers only when ready: AI provider, Resend email, WhatsApp/social integrations. Never advertise these as active until end-to-end tests pass.
7. Configure Paystack later in test mode, then complete signed webhook testing before live mode.

## Deployment note

GitHub Actions currently validates the static app and deploys GitHub Pages. Cloudflare Worker deployment is a separate release target and must be verified independently.

## Cost and safety notes

Keep optional paid integrations disabled until the business is ready to pay for usage. Supabase, hosting, AI generation, email, payment processing and messaging each have their own free-tier limits or usage charges. Do not promise uncapped AI usage or universal bank-transfer availability.

## Release decision

**Status: NOT CLEARED FOR PRODUCTION PAYMENTS OR GENERAL PUBLIC LAUNCH.** The code and database checks above passed, but the real-user isolation, authentication, device, Cloudflare and payment acceptance tests remain open.

## Latest review — 2026-12-01

- Neon theme commit `a641c41fb56c6bca7003733bf3cbb7b2c7038242`: JavaScript/assets validation passed and GitHub Pages deployment passed.
- Re-audited public SECURITY DEFINER routines and effective privileges. The 16 authenticated-callable routines are intentional application RPCs; reviewed authorization checks include signed-in identity, workspace membership/role, owner/admin gates, and platform-admin membership for the platform overview. Internal trigger/service-role routines are not executable by anon or authenticated clients.
- Supabase Security Advisor still reports the expected 16 authenticated-callable SECURITY DEFINER warnings. This is not a claim that the warnings are cleared; retain them until per-function automated allow/deny tests are completed.
- Supabase also reports leaked-password protection disabled. Enable it in Supabase Auth settings before public launch.
- Two RLS-without-policy INFO findings are on intentionally closed internal tables (`private.platform_admins` and `public.edge_rate_limits`); direct anon access is revoked. Review the private-table foreign-key index finding separately.
- The 67 unused-index notices are not grounds for mass deletion on a low-traffic development project. Reassess after representative production-like query workload exists.
