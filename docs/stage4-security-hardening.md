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

## Verification performed

The Stage 4 SQL invariant check passed:
- All public base tables have RLS enabled.
- The `anon` role has no direct table privileges in the public schema.
- The `anon` role cannot execute public-schema functions, including SECURITY DEFINER functions.
- All public-schema foreign keys have a valid leading-column index.

The Supabase security issue query returned no critical findings. The security linter still reports 16 authenticated-callable SECURITY DEFINER functions. These are deliberately granted authenticated RPCs and include membership/role checks or operation-specific authorization. In particular, platform-admin overview checks the caller against the private platform-admin allowlist. They must remain under review; the linter warning is not treated as proof of a vulnerability or as proof of safety.

## Test

Run `supabase/tests/stage4_security_invariants.sql` in the Supabase SQL Editor or the database test runner after schema changes. It is a catalog-level invariant test; it does not replace tests that sign in as two different business users and prove that one tenant cannot read or modify another tenant's rows.

## Remaining release gates

- Run end-to-end tenant isolation tests using two real test accounts and separate businesses.
- Test account signup, email confirmation, password reset, session expiry and account deletion.
- Review the 16 authenticated SECURITY DEFINER RPCs individually and add automated allow/deny tests for every role.
- Complete Paystack Test Mode checkout + signed webhook round-trip after the merchant webhook signing secret is configured.
- Test on physical Android and iOS devices.
- Confirm the Cloudflare Worker deployment serves the latest commit.

Do not use real customer or payment data until these release gates are complete. A passing database invariant check is not a full production security certification.
