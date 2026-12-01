create table if not exists public.support_tickets (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 customer_id uuid references public.customers(id) on delete set null,
 subject text not null check(length(trim(subject)) between 3 and 180),
 description text not null check(length(trim(description)) between 3 and 5000),
 status text not null default 'open' check(status in ('open','in_progress','waiting_customer','resolved','closed')),
 priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
 assigned_to uuid references auth.users(id) on delete set null,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 resolved_at timestamptz,
 customer_user_id uuid references auth.users(id) on delete set null
);
create table if not exists public.support_ticket_messages (
 id uuid primary key default gen_random_uuid(),
 ticket_id uuid not null references public.support_tickets(id) on delete cascade,
 business_id uuid not null references public.businesses(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade,
 message text not null check(length(trim(message)) between 1 and 5000),
 sender_type text not null default 'staff' check(sender_type in ('staff','customer')),
 is_public boolean not null default false,
 created_at timestamptz not null default now()
);
create index if not exists support_tickets_business_status_idx on public.support_tickets(business_id,status,updated_at desc);
create index if not exists support_tickets_customer_user_idx on public.support_tickets(customer_user_id,updated_at desc) where customer_user_id is not null;
create index if not exists support_tickets_customer_idx on public.support_tickets(customer_id,updated_at desc) where customer_id is not null;
create index if not exists support_ticket_messages_ticket_idx on public.support_ticket_messages(ticket_id,created_at);
alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
drop policy if exists "Workspace members read support tickets" on public.support_tickets;
create policy "Workspace members read support tickets" on public.support_tickets for select to authenticated using(public.has_business_role(business_id,array['owner','admin','staff','viewer']));
drop policy if exists "Operators create support tickets" on public.support_tickets;
create policy "Operators create support tickets" on public.support_tickets for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']) and created_by=(select auth.uid()));
drop policy if exists "Operators update support tickets" on public.support_tickets;
create policy "Operators update support tickets" on public.support_tickets for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']));
drop policy if exists "Workspace members read ticket messages" on public.support_ticket_messages;
create policy "Workspace members read ticket messages" on public.support_ticket_messages for select to authenticated using(public.has_business_role(business_id,array['owner','admin','staff','viewer']));
drop policy if exists "Operators add ticket messages" on public.support_ticket_messages;
create policy "Operators add ticket messages" on public.support_ticket_messages for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']) and sender_id=(select auth.uid()) and exists(select 1 from public.support_tickets t where t.id=support_ticket_messages.ticket_id and t.business_id=support_ticket_messages.business_id));
grant select on public.support_tickets,public.support_ticket_messages to authenticated;
grant insert,update on public.support_tickets to authenticated;
grant select,insert on public.support_ticket_messages to authenticated;
-- Keep ticket ownership and customer association immutable through the public Data API.
revoke insert,update on public.support_tickets from authenticated;
grant insert(business_id,customer_id,subject,description,priority,created_by) on public.support_tickets to authenticated;
grant update(status,priority,updated_at,resolved_at) on public.support_tickets to authenticated;

create or replace function public.validate_support_ticket_customer()
returns trigger language plpgsql set search_path=public as $$
begin
 if new.customer_id is not null and not exists(
  select 1 from public.customers c where c.id=new.customer_id and c.business_id=new.business_id
 ) then raise exception 'Customer must belong to the same business as the support ticket'; end if;
 return new;
end; $$;
drop trigger if exists support_ticket_customer_business_check on public.support_tickets;
create trigger support_ticket_customer_business_check
before insert or update of customer_id,business_id on public.support_tickets
for each row execute function public.validate_support_ticket_customer();
revoke all on function public.validate_support_ticket_customer() from public,anon,authenticated;