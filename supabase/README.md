# Supabase backend setup

This folder contains the first database migration for OmniBiz.

## Apply it

1. Create a Supabase project.
2. Open **SQL Editor** in the Supabase dashboard.
3. Paste and run `schema.sql`.
4. Enable email authentication in Authentication settings and configure the confirmation email flow before public launch.
5. Keep the project's `service_role` key private. It must never be added to frontend code, GitHub, screenshots or chat.

## Security model

- Each business has an owner and membership records.
- Every business-owned table is protected by Row Level Security (RLS).
- Users can only read records for businesses where they have a membership.
- Staff can manage operational records; viewers are read-only.
- Only owners can manage membership records.
- The database does not expose payment-provider secrets or process payments.

## Current status

This is the backend schema foundation only. The existing static pages still use browser localStorage and do not yet connect to this database. A Supabase project URL and publishable/anon key are required to connect the frontend. The publishable key is intended for client use with RLS enabled; the service_role key is not.

Before production, add automated RLS tests, stricter role-management workflows, audit logs, backup/restore procedures, rate limits and payment-provider webhook verification.
