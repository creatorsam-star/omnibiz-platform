-- OmniBiz supplier purchasing and auditable inventory ledger.
create table if not exists public.suppliers (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 name text not null check(char_length(btrim(name)) between 1 and 160), contact_name text, email text, phone text, address text, notes text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists suppliers_business_name_idx on public.suppliers(business_id,name);
create table if not exists public.purchase_orders (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 supplier_id uuid not null references public.suppliers(id) on delete restrict,
 reference text not null, status text not null default 'ordered' check(status in ('draft','ordered','received','cancelled')),
 notes text, ordered_at timestamptz not null default now(), received_at timestamptz,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(business_id,reference)
);
create table if not exists public.purchase_order_items (
 id uuid primary key default gen_random_uuid(), purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete restrict,
 quantity integer not null check(quantity>0), unit_cost numeric(14,2) not null check(unit_cost>=0),
 received_quantity integer not null default 0 check(received_quantity>=0 and received_quantity<=quantity)
);
create index if not exists purchase_orders_business_created_idx on public.purchase_orders(business_id,created_at desc);
create index if not exists purchase_items_po_idx on public.purchase_order_items(purchase_order_id);
create table if not exists public.inventory_movements (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete restrict,
 movement_type text not null check(movement_type in ('purchase','adjustment','sale','return','opening_balance')),
 quantity_change integer not null check(quantity_change<>0), unit_cost numeric(14,2), reference_type text, reference_id uuid, note text,
 created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create index if not exists inventory_movements_product_created_idx on public.inventory_movements(business_id,product_id,created_at desc);
alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.inventory_movements enable row level security;
drop policy if exists "Members read suppliers" on public.suppliers;
create policy "Members read suppliers" on public.suppliers for select to authenticated using(public.is_business_member(business_id));
drop policy if exists "Editors manage suppliers" on public.suppliers;
create policy "Editors insert suppliers" on public.suppliers for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Editors update suppliers" on public.suppliers for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Editors delete suppliers" on public.suppliers for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));
drop policy if exists "Members read purchase orders" on public.purchase_orders;
create policy "Members read purchase orders" on public.purchase_orders for select to authenticated using(public.is_business_member(business_id));
drop policy if exists "Editors manage purchase orders" on public.purchase_orders;
create policy "Editors insert purchase orders" on public.purchase_orders for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']) and created_by=(select auth.uid()));
create policy "Editors update purchase orders" on public.purchase_orders for update to authenticated using(public.has_business_role(business_id,array['owner','admin','staff'])) with check(public.has_business_role(business_id,array['owner','admin','staff']) and created_by=(select auth.uid()));
create policy "Editors delete purchase orders" on public.purchase_orders for delete to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));
drop policy if exists "Members read purchase order items" on public.purchase_order_items;
create policy "Members read purchase order items" on public.purchase_order_items for select to authenticated using(exists(select 1 from public.purchase_orders po where po.id=purchase_order_id and public.is_business_member(po.business_id)));
drop policy if exists "Editors manage purchase order items" on public.purchase_order_items;
create policy "Editors insert purchase order items" on public.purchase_order_items for insert to authenticated with check(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff'])));
create policy "Editors update purchase order items" on public.purchase_order_items for update to authenticated using(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff']))) with check(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff'])));
create policy "Editors delete purchase order items" on public.purchase_order_items for delete to authenticated using(exists(select 1 from public.purchase_orders po where po.id=purchase_order_items.purchase_order_id and public.has_business_role(po.business_id,array['owner','admin','staff'])));
drop policy if exists "Members read inventory movements" on public.inventory_movements;
create policy "Members read inventory movements" on public.inventory_movements for select to authenticated using(public.is_business_member(business_id));
revoke all on public.suppliers,public.purchase_orders,public.purchase_order_items,public.inventory_movements from anon,authenticated;
grant select,insert,update,delete on public.suppliers to authenticated;
grant select,insert,delete on public.purchase_orders to authenticated;
grant select,insert,delete on public.purchase_order_items to authenticated;
grant select on public.inventory_movements to authenticated;
grant all on public.suppliers,public.purchase_orders,public.purchase_order_items,public.inventory_movements to service_role;
create or replace function public.receive_purchase_order(p_purchase_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare po record; line record; new_stock integer; received_count integer:=0;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select p.* into po from public.purchase_orders p where p.id=p_purchase_order_id for update;
 if po.id is null or not public.has_business_role(po.business_id,array['owner','admin','staff']) then raise exception 'Purchase order not found or access denied'; end if;
 if po.status='received' then return jsonb_build_object('ok',true,'already_received',true); end if;
 if po.status<>'ordered' then raise exception 'Only ordered purchase orders can be received'; end if;
 for line in select poi.*,pr.stock,pr.cost_price from public.purchase_order_items poi join public.products pr on pr.id=poi.product_id where poi.purchase_order_id=po.id order by poi.product_id for update of pr loop
  if line.received_quantity<>0 then raise exception 'Purchase order contains previously received quantities'; end if;
  update public.products pr set stock=pr.stock+line.quantity,
    cost_price=case when pr.cost_price is null then line.unit_cost when pr.stock=0 then line.unit_cost else round(((pr.stock*pr.cost_price)+(line.quantity*line.unit_cost))/(pr.stock+line.quantity),2) end,
    updated_at=now() where pr.id=line.product_id and pr.business_id=po.business_id returning pr.stock into new_stock;
  if new_stock is null then raise exception 'Product does not belong to this business'; end if;
  update public.purchase_order_items set received_quantity=line.quantity where id=line.id;
  insert into public.inventory_movements(business_id,product_id,movement_type,quantity_change,unit_cost,reference_type,reference_id,note,created_by)
  values(po.business_id,line.product_id,'purchase',line.quantity,line.unit_cost,'purchase_order',po.id,'Stock received against '||po.reference,auth.uid());
  received_count:=received_count+1;
 end loop;
 if received_count=0 then raise exception 'Purchase order has no line items'; end if;
 update public.purchase_orders set status='received',received_at=now() where id=po.id;
 return jsonb_build_object('ok',true,'lines_received',received_count);
end; $$;
revoke all on function public.receive_purchase_order(uuid) from public,anon;
grant execute on function public.receive_purchase_order(uuid) to authenticated;
create or replace function public.adjust_inventory_stock(p_product_id uuid,p_quantity_change integer,p_note text)
returns integer language plpgsql security definer set search_path=''
as $$
declare p record; updated_stock integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_quantity_change=0 or abs(p_quantity_change)>100000 then raise exception 'Adjustment must be between -100000 and 100000 and cannot be zero'; end if;
 if char_length(btrim(coalesce(p_note,''))) not between 3 and 300 then raise exception 'Enter an adjustment reason (3–300 characters)'; end if;
 select pr.* into p from public.products pr where pr.id=p_product_id and public.has_business_role(pr.business_id,array['owner','admin','staff']) for update;
 if p.id is null then raise exception 'Product not found or access denied'; end if;
 update public.products set stock=stock+p_quantity_change,updated_at=now() where id=p.id and stock+p_quantity_change>=0 returning stock into updated_stock;
 if updated_stock is null then raise exception 'Stock cannot become negative'; end if;
 insert into public.inventory_movements(business_id,product_id,movement_type,quantity_change,unit_cost,reference_type,note,created_by)
 values(p.business_id,p.id,'adjustment',p_quantity_change,p.cost_price,'manual',btrim(p_note),auth.uid());
 return updated_stock;
end; $$;
revoke all on function public.adjust_inventory_stock(uuid,integer,text) from public,anon;
grant execute on function public.adjust_inventory_stock(uuid,integer,text) to authenticated;
create or replace function public.validate_purchase_order_refs()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if not exists(select 1 from public.purchase_orders po join public.suppliers s on s.id=po.supplier_id where po.id=new.purchase_order_id and po.business_id=s.business_id) then raise exception 'Supplier must belong to the same business as purchase order'; end if;
 if not exists(select 1 from public.purchase_orders po join public.products p on p.id=new.product_id where po.id=new.purchase_order_id and po.business_id=p.business_id) then raise exception 'Product must belong to the same business as purchase order'; end if;
 if exists(select 1 from public.purchase_orders po where po.id=new.purchase_order_id and po.status in ('received','cancelled')) then raise exception 'Received or cancelled purchase orders cannot be edited'; end if;
 return new;
end; $$;
drop trigger if exists purchase_order_items_validate on public.purchase_order_items;
create trigger purchase_order_items_validate before insert or update on public.purchase_order_items for each row execute function public.validate_purchase_order_refs();
revoke all on function public.validate_purchase_order_refs() from public,anon,authenticated;
create or replace function public.validate_purchase_order_header()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if not exists(select 1 from public.suppliers s where s.id=new.supplier_id and s.business_id=new.business_id) then raise exception 'Supplier must belong to the same business as purchase order'; end if;
 if tg_op='INSERT' and new.status='received' then raise exception 'Create purchase orders as ordered; receive them through the secure receive function'; end if;
 return new;
end; $$;
drop trigger if exists purchase_orders_header_validate on public.purchase_orders;
create trigger purchase_orders_header_validate before insert or update on public.purchase_orders for each row execute function public.validate_purchase_order_header();
revoke all on function public.validate_purchase_order_header() from public,anon,authenticated;
-- The browser cannot set purchase-order status to received: UPDATE is intentionally not granted.


-- Atomic purchase-order creation: never leave an empty header if its item fails.
create or replace function public.create_purchase_order_with_item(
 p_business_id uuid,p_supplier_id uuid,p_product_id uuid,p_quantity integer,p_unit_cost numeric,p_notes text default null
)
returns table(purchase_order_id uuid,purchase_order_reference text)
language plpgsql security definer set search_path=''
as $function$
declare actor uuid:=auth.uid(); new_order_id uuid; new_reference text;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 if not public.has_business_role(p_business_id,array['owner','admin','staff']) then raise exception 'You do not have permission to create purchase orders for this workspace'; end if;
 if p_quantity is null or p_quantity<1 or p_quantity>100000 then raise exception 'Quantity must be between 1 and 100000'; end if;
 if p_unit_cost is null or p_unit_cost<0 or p_unit_cost>999999999999 then raise exception 'Enter a valid non-negative unit cost'; end if;
 if p_notes is not null and char_length(p_notes)>300 then raise exception 'Notes must be 300 characters or fewer'; end if;
 if not exists(select 1 from public.suppliers s where s.id=p_supplier_id and s.business_id=p_business_id) then raise exception 'Supplier does not belong to this workspace'; end if;
 if not exists(select 1 from public.products p where p.id=p_product_id and p.business_id=p_business_id) then raise exception 'Product does not belong to this workspace'; end if;
 new_reference:='PO-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
 insert into public.purchase_orders(business_id,supplier_id,reference,status,notes,created_by) values(p_business_id,p_supplier_id,new_reference,'ordered',nullif(btrim(p_notes),''),actor) returning id into new_order_id;
 insert into public.purchase_order_items(purchase_order_id,product_id,quantity,unit_cost) values(new_order_id,p_product_id,p_quantity,round(p_unit_cost,2));
 return query select new_order_id,new_reference;
end;
$function$;
revoke all on function public.create_purchase_order_with_item(uuid,uuid,uuid,integer,numeric,text) from public,anon;
grant execute on function public.create_purchase_order_with_item(uuid,uuid,uuid,integer,numeric,text) to authenticated;
