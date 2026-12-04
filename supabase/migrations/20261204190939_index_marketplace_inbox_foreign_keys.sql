-- Add indexes for foreign keys introduced by the buyer/seller inbox.
-- These support joins, cleanup checks and notification/conversation lookups.
create index if not exists marketplace_conversations_customer_id_idx
  on public.marketplace_conversations (customer_id);

create index if not exists marketplace_customer_accounts_user_id_idx
  on public.marketplace_customer_accounts (user_id);

create index if not exists marketplace_messages_sender_id_idx
  on public.marketplace_messages (sender_id);

create index if not exists marketplace_notifications_business_id_idx
  on public.marketplace_notifications (business_id);

create index if not exists marketplace_notifications_conversation_id_idx
  on public.marketplace_notifications (conversation_id);

create index if not exists marketplace_notifications_order_id_idx
  on public.marketplace_notifications (order_id);
