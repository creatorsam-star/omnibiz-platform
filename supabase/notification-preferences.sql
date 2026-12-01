create table if not exists public.notification_preferences (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 email_order_created boolean not null default true,
 email_payment_received boolean not null default true,
 email_order_dispatched boolean not null default true,
 email_order_delivered boolean not null default true,
 owner_email text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.notification_events (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 order_id uuid references public.orders(id) on delete set null,
 event_type text not null check(event_type in ('order_created','payment_received','order_dispatched','order_delivered','notification_failed')),
 recipient_email text,
 channel text not null default 'email' check(channel in ('email','whatsapp')),
 status text not null default 'queued' check(status in ('queued','sent','failed','skipped')),
 provider_reference text,
 error_message text,
 created_at timestamptz not null default now(),
 sent_at timestamptz
);
create index if not exists notification_events_business_created_idx on public.notification_events(business_id,created_at desc);
create index if not exists notification_events_order_idx on public.notification_events(order_id,created_at desc);
alter table public.notification_preferences enable row level security;
alter table public.notification_events enable row level security;
revoke all on public.notification_preferences,public.notification_events from anon,authenticated;
grant all on public.notification_preferences,public.notification_events to service_role;
drop policy if exists "Service role manages notification preferences" on public.notification_preferences;
create policy "Service role manages notification preferences" on public.notification_preferences for all to service_role using(true) with check(true);
drop policy if exists "Service role manages notification events" on public.notification_events;
create policy "Service role manages notification events" on public.notification_events for all to service_role using(true) with check(true);
create or replace function public.get_notification_preferences(target_business uuid)
returns table(email_order_created boolean,email_payment_received boolean,email_order_dispatched boolean,email_order_delivered boolean,owner_email text)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 return query select p.email_order_created,p.email_payment_received,p.email_order_dispatched,p.email_order_delivered,p.owner_email
 from public.notification_preferences p where p.business_id=target_business;
 if not found then return query select true,true,true,true,null::text; end if;
end; $$;
create or replace function public.save_notification_preferences(target_business uuid, order_created boolean, payment_received boolean, order_dispatched boolean, order_delivered boolean, notification_email text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 if notification_email is not null and (length(notification_email)>254 or notification_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$') then raise exception 'Enter a valid notification email'; end if;
 insert into public.notification_preferences(business_id,email_order_created,email_payment_received,email_order_dispatched,email_order_delivered,owner_email)
 values(target_business,order_created,payment_received,order_dispatched,order_delivered,nullif(trim(notification_email),''))
 on conflict(business_id) do update set email_order_created=excluded.email_order_created,email_payment_received=excluded.email_payment_received,email_order_dispatched=excluded.email_order_dispatched,email_order_delivered=excluded.email_order_delivered,owner_email=excluded.owner_email,updated_at=now();
end; $$;
revoke all on function public.get_notification_preferences(uuid),public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.get_notification_preferences(uuid),public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,text) to authenticated;
create or replace function public.list_notification_events(target_business uuid)
returns table(event_id uuid,event_type text,channel text,status text,error_message text,created_at timestamptz,sent_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 return query select n.id,n.event_type,n.channel,n.status,n.error_message,n.created_at,n.sent_at
 from public.notification_events n where n.business_id=target_business order by n.created_at desc limit 30;
end; $$;
revoke all on function public.list_notification_events(uuid) from public,anon,authenticated;
grant execute on function public.list_notification_events(uuid) to authenticated;
alter table public.notification_preferences add column if not exists email_customer_receipt boolean not null default true;
alter table public.notification_events drop constraint if exists notification_events_event_type_check;
alter table public.notification_events add constraint notification_events_event_type_check
check(event_type in ('order_created','payment_received','customer_receipt','order_dispatched','order_delivered','notification_failed'));
create index if not exists notification_events_customer_receipts_idx
on public.notification_events(business_id,order_id,created_at desc)
where event_type='customer_receipt';
drop function if exists public.get_notification_preferences(uuid);
create function public.get_notification_preferences(target_business uuid)
returns table(email_order_created boolean,email_payment_received boolean,email_order_dispatched boolean,email_order_delivered boolean,email_customer_receipt boolean,owner_email text)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 return query select p.email_order_created,p.email_payment_received,p.email_order_dispatched,p.email_order_delivered,p.email_customer_receipt,p.owner_email
 from public.notification_preferences p where p.business_id=target_business;
 if not found then return query select true,true,true,true,true,null::text; end if;
end; $$;
drop function if exists public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,text);
create function public.save_notification_preferences(target_business uuid, order_created boolean, payment_received boolean, order_dispatched boolean, order_delivered boolean, customer_receipt boolean, notification_email text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 if notification_email is not null and (length(notification_email)>254 or notification_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$') then raise exception 'Enter a valid notification email'; end if;
 insert into public.notification_preferences(business_id,email_order_created,email_payment_received,email_order_dispatched,email_order_delivered,email_customer_receipt,owner_email)
 values(target_business,order_created,payment_received,order_dispatched,order_delivered,customer_receipt,nullif(trim(notification_email),''))
 on conflict(business_id) do update set email_order_created=excluded.email_order_created,email_payment_received=excluded.email_payment_received,email_order_dispatched=excluded.email_order_dispatched,email_order_delivered=excluded.email_order_delivered,email_customer_receipt=excluded.email_customer_receipt,owner_email=excluded.owner_email,updated_at=now();
end; $$;
revoke all on function public.get_notification_preferences(uuid),public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.get_notification_preferences(uuid),public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,boolean,text) to authenticated;