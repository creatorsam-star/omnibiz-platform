-- Advanced order management: activity timeline, internal notes and partial fulfilments.
create table if not exists public.order_activity (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 order_id uuid not null references public.orders(id) on delete cascade,
 event_type text not null check(event_type in ('order_created','status_changed','note_added','fulfilment_recorded','payment_update','other')),
 description text not null check(char_length(btrim(description)) between 1 and 500), metadata jsonb not null default '{}'::jsonb,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create table if not exists public.order_notes (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 order_id uuid not null references public.orders(id) on delete cascade,
 note text not null check(char_length(btrim(note)) between 1 and 2000), is_internal boolean not null default true,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.order_fulfilments (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 order_id uuid not null references public.orders(id) on delete cascade,
 order_item_id uuid not null references public.order_items(id) on delete cascade,
 quantity integer not null check(quantity > 0), note text,
 fulfilled_by uuid not null references auth.users(id), fulfilled_at timestamptz not null default now()
);
create index if not exists order_activity_order_created_idx on public.order_activity(order_id,created_at desc);
create index if not exists order_notes_order_created_idx on public.order_notes(order_id,created_at desc);
create index if not exists order_fulfilments_item_idx on public.order_fulfilments(order_item_id,fulfilled_at desc);
alter table public.order_activity enable row level security;
alter table public.order_notes enable row level security;
alter table public.order_fulfilments enable row level security;
drop policy if exists "Members read order activity" on public.order_activity;
create policy "Members read order activity" on public.order_activity for select to authenticated using(exists(select 1 from public.business_members bm where bm.business_id=order_activity.business_id and bm.user_id=(select auth.uid())));
drop policy if exists "Editors append order activity" on public.order_activity;
create policy "Editors append order activity" on public.order_activity for insert to authenticated with check(created_by=(select auth.uid()) and exists(select 1 from public.business_members bm where bm.business_id=order_activity.business_id and bm.user_id=(select auth.uid()) and bm.role in ('owner','admin','staff')));
drop policy if exists "Members read order notes" on public.order_notes;
create policy "Members read order notes" on public.order_notes for select to authenticated using(exists(select 1 from public.business_members bm where bm.business_id=order_notes.business_id and bm.user_id=(select auth.uid())));
drop policy if exists "Editors add order notes" on public.order_notes;
create policy "Editors add order notes" on public.order_notes for insert to authenticated with check(created_by=(select auth.uid()) and exists(select 1 from public.business_members bm where bm.business_id=order_notes.business_id and bm.user_id=(select auth.uid()) and bm.role in ('owner','admin','staff')));
drop policy if exists "Members read fulfilments" on public.order_fulfilments;
create policy "Members read fulfilments" on public.order_fulfilments for select to authenticated using(exists(select 1 from public.business_members bm where bm.business_id=order_fulfilments.business_id and bm.user_id=(select auth.uid())));
drop policy if exists "Editors record fulfilments" on public.order_fulfilments;
create policy "Editors record fulfilments" on public.order_fulfilments for insert to authenticated with check(fulfilled_by=(select auth.uid()) and exists(select 1 from public.business_members bm where bm.business_id=order_fulfilments.business_id and bm.user_id=(select auth.uid()) and bm.role in ('owner','admin','staff')));
revoke all on public.order_activity,public.order_notes,public.order_fulfilments from anon,authenticated;
grant select,insert on public.order_activity,public.order_notes,public.order_fulfilments to authenticated;
grant all on public.order_activity,public.order_notes,public.order_fulfilments to service_role;
create or replace function public.enforce_order_fulfilment_quantity()
returns trigger language plpgsql security definer set search_path=''
as $$
declare ordered_qty integer; already_fulfilled integer; target_business uuid; target_order uuid;
begin
 select oi.quantity,o.business_id,o.id into ordered_qty,target_business,target_order from public.order_items oi join public.orders o on o.id=oi.order_id where oi.id=new.order_item_id for update of o;
 if ordered_qty is null or target_order<>new.order_id or target_business<>new.business_id then raise exception 'Order item does not belong to this order'; end if;
 select coalesce(sum(f.quantity),0)::integer into already_fulfilled from public.order_fulfilments f where f.order_item_id=new.order_item_id;
 if already_fulfilled+new.quantity>ordered_qty then raise exception 'Fulfilled quantity cannot exceed ordered quantity'; end if;
 return new;
end; $$;
drop trigger if exists order_fulfilments_quantity_guard on public.order_fulfilments;
create trigger order_fulfilments_quantity_guard before insert on public.order_fulfilments for each row execute function public.enforce_order_fulfilment_quantity();
revoke all on function public.enforce_order_fulfilment_quantity() from public,anon,authenticated;
create or replace function public.log_order_activity()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if tg_op='INSERT' then insert into public.order_activity(business_id,order_id,event_type,description,metadata) values(new.business_id,new.id,'order_created','Order created',jsonb_build_object('status',new.status));
 elsif new.status is distinct from old.status then insert into public.order_activity(business_id,order_id,event_type,description,metadata) values(new.business_id,new.id,'status_changed','Order status changed from '||old.status||' to '||new.status,jsonb_build_object('old_status',old.status,'new_status',new.status)); end if;
 return new;
end; $$;
drop trigger if exists orders_log_activity on public.orders;
create trigger orders_log_activity after insert or update of status on public.orders for each row execute function public.log_order_activity();
revoke all on function public.log_order_activity() from public,anon,authenticated;