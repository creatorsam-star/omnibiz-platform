# Buyer and seller inbox

## Delivered
- A separate `inbox.html` page for private order conversations and account notifications.
- Buyers see orders associated with their confirmed sign-in email; sellers see orders belonging to their businesses.
- One conversation per order and buyer account. Messages support text and private JPEG/PNG/WebP image attachments (up to 5 MB per image); text is limited to 4,000 characters.
- In-app notifications are created for new orders, order-status changes, delivery-status changes, successful payment-record statuses, and new messages.
- Supabase Realtime subscriptions refresh message and notification views, with a 20-second refresh fallback.
- Conversations and messages are restricted to the buyer account and business members. Notifications are restricted to the recipient.
- The existing `support.html` / `support.js` ticketing inbox remains a separate feature for complaints, questions and customer-care cases.

## Buyer account linking
Sellers can open an order conversation without waiting for the buyer to sign in first. The server resolves the checkout email to an existing Supabase Auth account only when that exact email is confirmed, then securely links the customer record and creates the conversation automatically. If no verified OmniBiz account exists for that email, the buyer must create an account and verify the same checkout email; the seller does not need to wait for the buyer to sign in. The server never trusts an unverified checkout address or creates an account based only on an order email.

## Security
- All inbox tables have RLS enabled.
- The customer-account mapping is service-role-only.
- The Edge Function verifies the signed-in user and checks business membership or exact customer email/order association before returning or sending messages.
- Message and notification triggers use idempotency keys for generated notifications.
- The Edge Function keeps JWT verification enabled; the service-role key is never sent to the browser.

## Current boundaries
- Image attachments are private and limited to JPEG, PNG or WebP up to 5 MB. Other files are not accepted.
- Notifications are in-app and update while the inbox is open. Native browser push / background push is not enabled.
- Email and WhatsApp notifications are not sent by this inbox feature.
- The buyer must have an OmniBiz account with the exact checkout email verified. A prior sign-in to the customer portal is no longer required for the seller to initiate the conversation.
- Support tickets remain separate and unchanged.

## Verification and rollout
The migration adds RLS-protected tables and order/payment/message notification triggers. GitHub Actions checks the browser JavaScript and type-checks the new Edge Function. The Edge Function is deployed to the connected Supabase project. Run buyer and seller end-to-end checks with test accounts before using real customer orders.


## Service-role access correction
A follow-up database migration restores the minimum table privileges required by the server-side inbox function. The Stage 4 privilege hardening had left `service_role` without SELECT on `business_members`, which caused the seller-access lookup to fail even though the seller membership row and role were valid. The correction grants only the inbox function's required table operations to `service_role`; browser roles remain restricted by RLS and do not receive the service-role key.
