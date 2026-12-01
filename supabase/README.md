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

The OmniBiz frontend connects to this Supabase project through the publishable key and RLS. Additional SQL modules in this folder provide stock management, inventory fulfilment, storefront settings, performance indexes, storefront stock reservations and delivery tracking. Apply the relevant SQL modules to a new project in dependency order; this repository’s connected project already has them applied.

The storefront reservation module enables pg_cron and schedules `expire_storefront_stock_reservations()` every five minutes. Reservations expire after 30 minutes; cancellation returns reserved stock. Before production, add automated RLS tests, audit logs, backup/restore procedures, durable rate limits and full payment-provider end-to-end verification.


Team access is managed by `team-invitations.sql`. Invitations are bound to an email address, stored as token hashes, expire after seven days and are accepted only by a signed-in account with the matching email. The owner/admin shares the generated link manually; automatic email delivery is not configured.
