# Stage 6 — marketplace quality and operational readiness

## Scope

Stage 6 strengthens the buyer/seller marketplace path with reusable validation, automated regression coverage and a real post-deploy marketplace API check. It uses the existing GitHub Actions, Cloudflare Worker and Supabase project; no paid monitoring vendor or paid infrastructure is added.

## Implemented

### Buyer and seller dispute journey validation
- Added shared, pure validation helpers for private order references, 64-character confirmation tokens, supported dispute categories, description limits and seller response limits.
- Wired the buyer dispute-opening, buyer evidence-upload and seller-response Edge Functions to those shared helpers so production handlers and unit tests use the same rules.
- Added regression tests for valid/invalid order references, token length and character set, dispute categories, description/response boundaries, and file signature checks.
- Evidence validation checks the actual file bytes, not only the browser-supplied MIME type. Supported formats remain JPEG, PNG, WebP, PDF and MP4; SVG is intentionally excluded. The per-file cap remains 10 MiB.

### Deployment and buyer discovery smoke test
- Cloudflare deployment now verifies the marketplace homepage and PWA manifest as before.
- It additionally reads the deployed browser-safe Supabase configuration and calls the public marketplace Edge Function.
- The smoke test requires a successful response with products and categories arrays. It does not require a seller to have published products, so an empty catalogue is a valid new-marketplace state.
- No service-role key or other private secret is exposed or added to the workflow.

### Continuous integration
- GitHub Actions type-checks the shared validation module and runs its Deno regression tests on pushes and pull requests to main.
- Existing browser syntax, local asset, Edge Function type checks, customer portal tests and Paystack signature tests remain in the validation workflow.

## Security and privacy boundaries retained
- Buyer dispute creation and evidence uploads continue to require the private order tracking reference/token pair.
- Seller responses continue through the authenticated RPC, which enforces workspace membership and role permissions.
- Evidence access continues to require a signed-in seller workspace member with an allowed role; signed evidence URLs remain short-lived.
- Public API smoke checks use only the existing browser-safe publishable key. No private keys are placed in source control or CI logs.

## Verification
The new CI and deployment workflows are triggered by the Stage 6 commits. Their final run results are recorded after GitHub Actions completes. A passing static/unit test suite does not replace live buyer/seller acceptance tests with separate test identities.

## Remaining release gates — not claimed complete
- Run a real buyer order from a published seller storefront through Paystack Test Mode, signed webhook verification, order status update and receipt. The owner has deferred Paystack webhook setup; no payment credentials or webhook secrets were added by Stage 6.
- Test buyer dispute opening, evidence upload, seller reply, staff evidence access and resolution using separate buyer/seller accounts and an actual test order.
- Verify tenant isolation for two independent businesses and the full owner/admin/staff/viewer permission matrix.
- Exercise refund, cancellation, chargeback and delivery exception handling before accepting real transactions. These are not represented as automated or fully operational by this stage.
- Configure a support contact/incident owner and rehearse backup restoration before production.
- Use Cloudflare and Supabase built-in analytics/logs for manual monitoring on free tiers; continuous alert routing, long-term log retention and a formal on-call process are not configured.
- Review privacy notice, terms, refund policy and seller/buyer responsibilities before public commercial launch.

## Cost and launch status
No paid services, subscriptions or infrastructure upgrades are required for this stage. Existing provider credentials remain the owner's responsibility and are not requested or stored here.

**Status:** Stage 6 code and automated checks are implemented. Production launch is still blocked on the external payment, real-account acceptance, operational and legal gates above. OmniBiz remains a development preview.

## Verified GitHub Actions results — 4 December 2026

- Validation run #698 (run ID 47398506270): passed. Browser JavaScript syntax, local asset references, all configured Edge Function type checks, new shared validation type check, marketplace dispute regression tests, customer portal tests and Paystack signature tests all passed.
- Cloudflare deployment run #418 (run ID 47398506288): passed. The live Worker deployed successfully; homepage, PWA manifest and public marketplace API smoke checks passed. The public marketplace API returned the expected products/categories shape and reported 1 published product during this check.
- GitHub Pages fallback run #1032 (run ID 47398506340): build and deploy both passed.

These results verify the automated checks and deployed public catalogue endpoint at the time of the run. They do not certify payment collection, refunds, dispute resolution with real buyer/seller identities or production operations.
