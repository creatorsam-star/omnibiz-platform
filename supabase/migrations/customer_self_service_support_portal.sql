alter table public.support_tickets
  add column if not exists customer_user_id uuid references auth.users(id) on delete set null;
alter table public.support_ticket_messages
  add column if not exists sender_type text not null default 'staff'
    check (sender_type in ('staff','customer')),
  add column if not exists is_public boolean not null default false;

create index if not exists support_tickets_customer_user_idx
  on public.support_tickets(customer_user_id,updated_at desc)
  where customer_user_id is not null;
create index if not exists support_tickets_customer_idx
  on public.support_tickets(customer_id,updated_at desc)
  where customer_id is not null;

comment on column public.support_tickets.customer_user_id is
  'Authenticated customer account that opened or owns this portal ticket.';
comment on column public.support_ticket_messages.is_public is
  'Only true messages are exposed to the customer portal; internal notes remain private.';
