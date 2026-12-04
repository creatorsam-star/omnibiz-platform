# Stage 4 — security and reliability hardening

## Applied to the connected Supabase project

Migrations applied:
- `20261201210102_stage4_foreign_key_indexes_and_rate_limit_privileges`
- `20261201210215_stage4_revoke_default_public_api_privileges`

Changes:
- Added indexes for the remaining uncovered public-schema foreign keys.
- Revoked all direct table privileges from the `anon` database role on public-schema tables. Public storefront and customer-facing operations must go through their narrowly scoped Edge Functions.
- Revoked unnecessary `TRUNCATE`, `REFERENCES`, and `TRIGGER` table privileges from `authenticated`.
- Revoked inherited `PUBLIC` and `anon` execution on public-schema database functions. Existing explicitly granted authenticated RPCs remain available.
- Revoked inherited execute privileges for future public-schema functions by default.
- Preserved rate-limit storage behind server-controlled operations.

## Live verification — 4 December 2026

The live catalog invariant test passed:
- Public base tables without RLS: **0**
- Public tables with direct `anon` privileges: **0**
- Public functions executable by `anon`: **0**
- Public foreign keys without a valid leading-column index: **0**
- Authenticated-callable `SECURITY DEFINER` functions without an empty pinned `search_path`: **0**

There are currently **27** authenticated-callable `SECURITY DEFINER` functions. A static review confirmed all 27 pin `search_path` to an empty value; 26 reference `auth.uid()` directly, while `adjust_product_stock` delegates to `adjust_inventory_stock`, which performs the authenticated business-role check. These functions remain explicitly callable by authenticated users because they implement application operations and authorization checks. This static review is not a substitute for executing allow/deny tests for every role and tenant.

Supabase's security issue check currently reports **no critical findings**. Remaining warnings:
- Leaked-password protection is disabled in Supabase Auth. This is an Auth dashboard setting and was not changed by the database migrations.
- The linter flags the 27 authenticated-callable `SECURITY DEFINER` functions. Their existence is intentional, but their authorization behaviour still requires role-based tests.

The repository test `supabase/tests/stage4_security_invariants.sql` now also asserts that every authenticated-callable public `SECURITY DEFINER` function has an empty pinned `search_path`.

## Remaining release gates

These require real test identities, provider configuration, or physical devices and cannot honestly be marked complete by a catalog-only database check:

- Run end-to-end tenant isolation tests using two test accounts and separate businesses; prove that one tenant cannot read or modify another tenant's records.
- Test account signup, email confirmation, password reset, session expiry and account deletion.
- Add automated allow/deny tests for all 27 authenticated-callable `SECURITY DEFINER` functions and each relevant business role.
- Enable leaked-password protection in Supabase Auth, then rerun the security check.
- Complete Paystack Test Mode checkout and signed webhook round-trip after the merchant webhook signing secret is configured. Paystack webhook setup remains deferred.
- Test install, navigation and offline behaviour on physical Android and iOS devices.
- Confirm the Cloudflare Worker serves the latest deployed commit.

Do not use real customer or payment data until these release gates are complete. A passing database invariant check is not a full production security certification.
