drop policy if exists "Operators create support tickets" on public.support_tickets;
create policy "Operators create support tickets"
on public.support_tickets for insert to authenticated
with check (
 public.has_business_role(business_id,array['owner','admin','staff'])
 and created_by=(select auth.uid())
);
drop policy if exists "Operators add ticket messages" on public.support_ticket_messages;
create policy "Operators add ticket messages"
on public.support_ticket_messages for insert to authenticated
with check (
 public.has_business_role(business_id,array['owner','admin','staff'])
 and sender_id=(select auth.uid())
 and exists(select 1 from public.support_tickets t where t.id=support_ticket_messages.ticket_id and t.business_id=support_ticket_messages.business_id)
);