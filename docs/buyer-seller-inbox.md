# Buyer and seller inbox

## Delivered
- A separate `inbox.html` page for private order conversations and account notifications.
- Buyers see orders associated with their confirmed sign-in email; sellers see orders belonging to their businesses.
- One conversation per order and buyer account. Messages are text-only, limited to 4,000 characters.
- In-app notifications are created for new orders, order-status changes, delivery-status changes, successful payment-record statuses, and new messages.
- Supabase Realtime subscriptions refresh message and notification views, with a 20-second refresh fallback.
- Conversations and messages are restricted to the buyer account and business members. Notifications are restricted to the recipient.
- The existing `support.html` / `support.js` ticketing inbox remains a separate feature for complaints, questions and customer-care cases.

## Buyer account linking
The buyer must sign in to the customer portal once using the same confirmed email address used at checkout. The inbox securely links the matching customer record to that authenticated account. Sellers can then open the order conversation. This prevents a seller from selecting an unrelated user's account or exposing an order to an unverified email.

## Security
- All inbox tables have RLS enabled.
- The customer-account mapping is service-role-only.
- The Edge Function verifies the signed-in user and checks business membership or exact customer email/order association before returning or sending messages.
- Message and notification triggers use idempotency keys for generated notifications.
- The Edge Function keeps JWT verification enabled; the service-role key is never sent to the browser.

## Current boundaries
- Messaging is currently text-only; image/file attachments are not enabled.
- Notifications are in-app and update while the inbox is open. Native browser push / background push is not enabled.
- Email and WhatsApp notifications are not sent by this inbox feature.
- The user must sign in to their customer account once before a seller can initiate a conversation with them.
- Support tickets remain separate and unchanged.

## Verification and rollout
The migration adds RLS-protected tables and order/payment/message notification triggers. GitHub Actions checks the browser JavaScript and type-checks the new Edge Function. The Edge Function is deployed to the connected Supabase project. Run buyer and seller end-to-end checks with test accounts before using real customer orders.
