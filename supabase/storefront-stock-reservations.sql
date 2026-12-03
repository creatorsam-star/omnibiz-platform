-- OmniBiz: atomic inventory reservations for public storefront orders.
-- Stock is reserved at checkout. Cash-on-delivery reservations remain held until seller action.
create table if not exists public.stock_reservations (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 order_id uuid not null references public.orders(id) on delete cascade,
 order_item_id uuid not null unique references public.order_items(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete restrict,
 quantity integer not null check(quantity>0),
 status text not null default 'reserved' check(status in ('reserved','released','fulfilled')),
 expires_at timestamptz not null default(now()+interval '30 minutes'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists stock_reservations_expiry_idx on public.stock_reservations(expires_at) where status='reserved';
create index if not exists stock_reservations_order_idx on public.stock_reservations(order_id,status);
alter table public.stock_reservations enable row level security;
drop policy if exists "Members read stock reservations" on public.stock_reservations;
create policy "Members read stock reservations" on public.stock_reservations for select to authenticated using(public.is_business_member(business_id));
grant select on public.stock_reservations to authenticated;
revoke insert,update,delete on public.stock_reservations from anon,authenticated;

create or replace function public.reserve_storefront_order_stock(target_order uuid)
returns void language plpgsql security definer set search_path=public as $$
declare order_business uuid; line record;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Service role required'; end if;
 select business_id into order_business from public.orders where id=target_order and status='pending' for update;
 if order_business is null then raise exception 'Pending order not found'; end if;
 if exists(select 1 from public.stock_reservations where order_id=target_order) then raise exception 'Stock already reserved for this order'; end if;
 if not exists(select 1 from public.order_items where order_id=target_order) then raise exception 'Order has no items'; end if;
 if exists(select 1 from public.order_items oi left join public.products p on p.id=oi.product_id where oi.order_id=target_order and (oi.product_id is null or p.id is null or p.business_id<>order_business)) then raise exception 'Order contains an invalid product line'; end if;
 for line in select oi.id as order_item_id,oi.product_id,oi.quantity,p.stock from public.order_items oi join public.products p on p.id=oi.product_id where oi.order_id=target_order and p.business_id=order_business order by p.id for update of p
 loop
  if line.quantity<1 or line.stock<line.quantity then raise exception 'Insufficient stock for one or more products'; end if;
  update public.products set stock=stock-line.quantity,updated_at=now() where id=line.product_id and business_id=order_business and stock>=line.quantity;
  if not found then raise exception 'Stock changed during reservation; please retry'; end if;
  insert into public.stock_reservations(business_id,order_id,order_item_id,product_id,quantity) values(order_business,target_order,line.order_item_id,line.product_id,line.quantity);
 end loop;
end; $$;

create or replace function public.release_order_stock_reservations(target_order uuid)
returns integer language plpgsql security definer set search_path=public as $$
declare reservation record; released_count integer:=0;
begin
 for reservation in select * from public.stock_reservations where order_id=target_order and status='reserved' order by product_id for update
 loop
  update public.products set stock=stock+reservation.quantity,updated_at=now() where id=reservation.product_id and business_id=reservation.business_id;
  update public.stock_reservations set status='released',updated_at=now() where id=reservation.id;
  released_count:=released_count+1;
 end loop;
 return released_count;
end; $$;

create or replace function public.deduct_order_stock_on_completion()
returns trigger language plpgsql security definer set search_path=public as $$
declare line record; reservation_status text;
begin
 if new.status='completed' and old.status is distinct from 'completed' then
  for line in select oi.id as order_item_id,oi.product_id,oi.quantity from public.order_items oi where oi.order_id=new.id order by oi.product_id
  loop
   select status into reservation_status from public.stock_reservations where order_item_id=line.order_item_id for update;
   if reservation_status='reserved' then
    update public.stock_reservations set status='fulfilled',updated_at=now() where order_item_id=line.order_item_id and status='reserved';
    insert into public.stock_movements(business_id,product_id,order_id,order_item_id,quantity_change) values(new.business_id,line.product_id,new.id,line.order_item_id,-line.quantity) on conflict(order_item_id) do nothing;
   elsif reservation_status is null then
    if not exists(select 1 from public.stock_movements where order_item_id=line.order_item_id) then
     update public.products set stock=stock-line.quantity,updated_at=now() where id=line.product_id and business_id=new.business_id and stock>=line.quantity;
     if not found then raise exception 'Insufficient stock for product line %. Increase stock before completing this order.',line.order_item_id; end if;
     insert into public.stock_movements(business_id,product_id,order_id,order_item_id,quantity_change) values(new.business_id,line.product_id,new.id,line.order_item_id,-line.quantity);
    end if;
   else raise exception 'Stock reservation for order line % was already released; cannot complete this order.',line.order_item_id;
   end if;
  end loop;
 end if;
 return new;
end; $$;

create or replace function public.release_cancelled_order_stock()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status='cancelled' and old.status is distinct from 'cancelled' then perform public.release_order_stock_reservations(new.id); end if;
 return new;
end; $$;
drop trigger if exists orders_release_stock_on_cancel on public.orders;
create trigger orders_release_stock_on_cancel after update of status on public.orders for each row execute function public.release_cancelled_order_stock();

create or replace function public.expire_storefront_stock_reservations()
returns integer language plpgsql security definer set search_path=public as $$
declare expired_order record; expired_count integer:=0;
begin
 for expired_order in
  select r.order_id from public.stock_reservations r join public.orders o on o.id=r.order_id
  where r.status='reserved' and r.expires_at<=now() and o.status='pending'
   -- Cash-on-delivery orders must not auto-expire while the customer awaits delivery.
   and not exists(select 1 from public.payment_records pr where pr.order_id=r.order_id and pr.method='cash')
   and r.id=(select r2.id from public.stock_reservations r2 where r2.order_id=r.order_id and r2.status='reserved' and r2.expires_at<=now() order by r2.id limit 1)
  order by r.order_id for update of r skip locked
 loop
  update public.orders set status='cancelled',updated_at=now() where id=expired_order.order_id and status='pending';
  update public.payment_records set status='failed' where order_id=expired_order.order_id and status='pending';
  expired_count:=expired_count+1;
 end loop;
 return expired_count;
end; $$;

revoke all on function public.reserve_storefront_order_stock(uuid) from public,anon,authenticated;
revoke all on function public.release_order_stock_reservations(uuid) from public,anon,authenticated;
revoke all on function public.expire_storefront_stock_reservations() from public,anon,authenticated;
grant execute on function public.reserve_storefront_order_stock(uuid) to service_role;
grant execute on function public.expire_storefront_stock_reservations() to service_role;
revoke all on function public.release_cancelled_order_stock() from public,anon,authenticated;

-- Enable pg_cron, then schedule: select cron.schedule('omnibiz-expire-storefront-reservations','*/5 * * * *','select public.expire_storefront_stock_reservations();');
