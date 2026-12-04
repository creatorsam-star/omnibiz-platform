# Stage 5 — deployment and launch readiness

## Scope

Stage 5 makes each Cloudflare deployment verify that the public OmniBiz marketplace is actually serving the newly deployed static app. It also records the current release state and the external dependencies that must remain disabled or unconfigured until the owner is ready.

## Implemented

- Cloudflare Workers deployment remains automatic on pushes to `main`.
- The deployment workflow now performs a post-deploy HTTP smoke check against the configured production Worker URL.
- The smoke check verifies that the homepage responds successfully and contains the expected OmniBiz marketplace title.
- The smoke check fetches the PWA manifest and validates that it contains a name, start URL and at least one icon.
- GitHub Actions validation continues to check browser JavaScript syntax, local page/asset references, Edge Function types, customer portal helpers and Paystack webhook signature verification.
- GitHub Pages remains configured as a fallback deployment workflow.
- No paid hosting, new Supabase project, paid add-on or new external service is introduced by this stage.

## Current deployment endpoints

- Cloudflare Worker: https://omnibiz-platform.philipssamuel127.workers.dev
- GitHub repository: https://github.com/creatorsam-star/omnibiz-platform

## Release gates and known limitations

This is a deployed development preview, not a public production launch certification.

- Paystack live payments remain disabled. Test Mode checkout and the signed webhook round-trip require the merchant's Paystack test credentials and webhook signing secret. Webhook setup remains deferred at the owner's request.
- Supabase Leaked Password Protection remains disabled because it is a paid-plan feature on the current account. No upgrade is required for this stage.
- Email delivery, AI generation and social integrations require provider credentials and have not been represented as live where credentials are absent.
- Marketplace seller onboarding, buyer checkout, refunds/disputes and fulfilment need end-to-end testing with dedicated test accounts before real transactions.
- Production operations still need a verified custom domain, support/contact process, backup/restore rehearsal, privacy/terms review and monitoring/incident ownership.
- Do not store real customer/payment data or announce a full production launch until the above gates are addressed.

## Completion criteria

- [x] Cloudflare deployment workflow configured.
- [x] GitHub Pages fallback workflow retained.
- [x] Browser and Edge Function validation workflow retained.
- [x] Post-deploy Cloudflare homepage and PWA manifest smoke checks added.
- [ ] Confirm the new smoke-check workflow passes after the next push.
- [ ] Configure and verify provider credentials only when the owner is ready.
- [ ] Complete payment, marketplace and operational launch gates before accepting real customer transactions.

## Status

Stage 5 implementation is committed. Deployment smoke-check verification is pending the GitHub Actions run triggered by this commit. The product remains an early-access development preview; the stage does not claim that all commercial launch gates are complete.
