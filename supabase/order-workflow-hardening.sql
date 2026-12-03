-- OmniBiz order workflow hardening
-- These statements have already been applied to the active Supabase project.
-- Keep this file as the reproducible SQL record for the changes.

-- Orders are retained for auditability and to avoid cascading away active
-- stock reservations without restoring the reserved inventory. Cancel instead.
drop policy if exists "Staff delete orders" on public.orders;
revoke delete on table public.orders from authenticated;
comment on table public.orders is
  'Order history is retained; cancel orders to release reservations instead of deleting them.';

-- Completed and cancelled are terminal states. Delivery data is immutable
-- after the customer has confirmed receipt.
create or replace function public.guard_terminal_order_states()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('completed','cancelled')
     and new.status is distinct from old.status then
    raise exception 'Completed and cancelled orders are final and cannot be reopened or changed';
  end if;

  if old.customer_confirmed_at is not null
     and new.delivery_status is distinct from old.delivery_status then
    raise exception 'Delivery details are locked after customer confirmation';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_terminal_order_states on public.orders;
create trigger guard_terminal_order_states
before update of status, delivery_status on public.orders
for each row execute function public.guard_terminal_order_states();

revoke all on function public.guard_terminal_order_states() from public, anon, authenticated;

-- The same trigger function is attached to orders, order_items and
-- payment_records. Branch by table before accessing table-specific NEW fields.
create or replace function public.validate_business_references()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'orders' then
    if new.customer_id is not null and not exists (
      select 1 from public.customers c
      where c.id = new.customer_id and c.business_id = new.business_id
    ) then
      raise exception 'Customer must belong to the same business as the order';
    end if;

  elsif tg_table_name = 'order_items' then
    if new.product_id is not null and not exists (
      select 1
      from public.orders o
      join public.products p on p.id = new.product_id
      where o.id = new.order_id and o.business_id = p.business_id
    ) then
      raise exception 'Product must belong to the same business as the order';
    end if;

  elsif tg_table_name = 'payment_records' then
    if new.order_id is not null and not exists (
      select 1 from public.orders o
      where o.id = new.order_id and o.business_id = new.business_id
    ) then
      raise exception 'Order must belong to the same business as the payment';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.validate_business_references() from public, anon, authenticated;


-- Customer-only delivery confirmation. The raw 256-bit token is returned once
-- to the buyer at checkout; only its SHA-256 hash is stored in this private table.
create table if not exists private.order_confirmation_tokens (
  order_id uuid primary key references public.orders(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default (now() + interval '90 days'),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table private.order_confirmation_tokens enable row level security;
revoke all on table private.order_confirmation_tokens from public, anon, authenticated;
grant select, insert, update on table private.order_confirmation_tokens to service_role;

create or replace function public.store_order_confirmation_token(target_order uuid, target_hash text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if target_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid confirmation token hash'; end if;
  insert into private.order_confirmation_tokens(order_id, token_hash) values(target_order, target_hash);
end;
$$;
revoke all on function public.store_order_confirmation_token(uuid,text) from public, anon, authenticated;
grant execute on function public.store_order_confirmation_token(uuid,text) to service_role;

create or replace function public.confirm_order_delivery_with_token(target_order uuid, target_hash text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_confirmed_at timestamptz := now();
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if target_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid confirmation token'; end if;
  select * into v_order from public.orders where id = target_order for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.customer_confirmed_at is not null then return v_order.customer_confirmed_at; end if;
  if v_order.delivery_status <> 'delivered' then raise exception 'Order is not ready for customer confirmation'; end if;
  update private.order_confirmation_tokens set consumed_at = v_confirmed_at
    where order_id = target_order and token_hash = target_hash
      and consumed_at is null and expires_at > v_confirmed_at;
  if not found then raise exception 'Invalid or expired customer confirmation link'; end if;
  update public.orders set customer_confirmed_at = v_confirmed_at, status = 'completed' where id = target_order;
  insert into public.order_activity(business_id,order_id,event_type,description,metadata)
    values(v_order.business_id,target_order,'other','Customer confirmed successful delivery',
      jsonb_build_object('confirmed_at',v_confirmed_at,'source','private_customer_confirmation_link'));
  return v_confirmed_at;
end;
$$;
revoke all on function public.confirm_order_delivery_with_token(uuid,text) from public, anon, authenticated;
grant execute on function public.confirm_order_delivery_with_token(uuid,text) to service_role;

-- Keep the Products page quick +/- stock controls on the same audited path
-- as the Inventory page. Every manual adjustment records actor and reason.
create or replace function public.adjust_product_stock(target_product uuid, stock_change integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.adjust_inventory_stock(
    target_product,
    stock_change,
    'Quick adjustment from Products page'
  );
end;
$$;

revoke all on function public.adjust_product_stock(uuid, integer) from public, anon;
grant execute on function public.adjust_product_stock(uuid, integer) to authenticated;


-- Preserve customer order, support, review and loyalty history on deletion.
create or replace function public.protect_customer_history_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.orders where customer_id = old.id)
     or exists (select 1 from public.support_tickets where customer_id = old.id)
     or exists (select 1 from public.product_reviews where customer_id = old.id)
     or exists (select 1 from public.customer_loyalty_accounts where customer_id = old.id)
     or exists (select 1 from public.customer_loyalty_ledger where customer_id = old.id) then
    raise exception 'Customer has order, support, review or loyalty history and cannot be deleted';
  end if;
  return old;
end;
$$;

drop trigger if exists protect_customer_history_delete on public.customers;
create trigger protect_customer_history_delete
before delete on public.customers
for each row execute function public.protect_customer_history_delete();
revoke all on function public.protect_customer_history_delete() from public, anon, authenticated;

-- A purchase order may only be marked received through receive_purchase_order().
create or replace function public.guard_purchase_order_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Purchase orders are retained for audit history; cancel instead of deleting';
  end if;
  if old.status in ('received','cancelled')
     and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'Received or cancelled purchase orders are locked';
  end if;
  if new.status = 'received' and old.status is distinct from 'received'
     and coalesce(current_setting('omnibiz.receive_purchase_order', true), '') <> 'on' then
    raise exception 'Use the secure receive purchase order action to receive stock';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_purchase_order_lifecycle on public.purchase_orders;
create trigger guard_purchase_order_lifecycle
before update or delete on public.purchase_orders
for each row execute function public.guard_purchase_order_lifecycle();
revoke all on function public.guard_purchase_order_lifecycle() from public, anon, authenticated;

drop policy if exists "Editors delete purchase orders" on public.purchase_orders;
revoke delete on table public.purchase_orders from public, anon, authenticated;

-- Receiving updates stock, weighted cost, received quantities and movement
-- history in one transaction. The transaction-local flag is set only here.
create or replace function public.receive_purchase_order(p_purchase_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare po record; line record; new_stock integer; received_count integer:=0;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select p.* into po from public.purchase_orders p where p.id=p_purchase_order_id for update;
 if po.id is null or not public.has_business_role(po.business_id,array['owner','admin','staff']) then
   raise exception 'Purchase order not found or access denied';
 end if;
 if po.status='received' then return jsonb_build_object('ok',true,'already_received',true); end if;
 if po.status<>'ordered' then raise exception 'Only ordered purchase orders can be received'; end if;
 for line in
   select poi.*,pr.stock,pr.cost_price
   from public.purchase_order_items poi
   join public.products pr on pr.id=poi.product_id
   where poi.purchase_order_id=po.id
   order by poi.product_id
   for update of pr
 loop
  if line.received_quantity<>0 then
    raise exception 'Purchase order contains previously received quantities';
  end if;
  update public.products pr set
    stock=pr.stock+line.quantity,
    cost_price=case
      when pr.cost_price is null then line.unit_cost
      when pr.stock=0 then line.unit_cost
      else round(((pr.stock*pr.cost_price)+(line.quantity*line.unit_cost))/(pr.stock+line.quantity),2)
    end,
    updated_at=now()
  where pr.id=line.product_id and pr.business_id=po.business_id
  returning pr.stock into new_stock;
  if new_stock is null then raise exception 'Product does not belong to this business'; end if;
  update public.purchase_order_items set received_quantity=line.quantity where id=line.id;
  insert into public.inventory_movements(
    business_id,product_id,movement_type,quantity_change,unit_cost,
    reference_type,reference_id,note,created_by
  ) values(
    po.business_id,line.product_id,'purchase',line.quantity,line.unit_cost,
    'purchase_order',po.id,'Stock received against '||po.reference,auth.uid()
  );
  received_count:=received_count+1;
 end loop;
 if received_count=0 then raise exception 'Purchase order has no line items'; end if;
 perform set_config('omnibiz.receive_purchase_order','on',true);
 update public.purchase_orders set status='received',received_at=now() where id=po.id;
 return jsonb_build_object('ok',true,'lines_received',received_count);
end;
$$;


-- Tenant ownership is immutable for business-owned records. Without this,
-- a user who belongs to two workspaces could move a customer/product/order
-- to the other workspace and detach it from its existing business history.
create or replace function public.prevent_business_scope_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.business_id is distinct from old.business_id then
    raise exception 'A record cannot be moved between business workspaces';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_business_scope_change() from public, anon, authenticated;

do $$
declare r record;
begin
  for r in
    select c.table_name
    from information_schema.columns c
    where c.table_schema='public'
      and c.column_name='business_id'
      and c.table_name <> 'business_members'
  loop
    execute format('drop trigger if exists prevent_business_scope_change on public.%I',r.table_name);
    execute format(
      'create trigger prevent_business_scope_change before update of business_id on public.%I for each row execute function public.prevent_business_scope_change()',
      r.table_name
    );
  end loop;
end;
$$;
