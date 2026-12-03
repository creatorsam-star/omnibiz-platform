-- Supplier payment audit protection: immutable original payment details and one-way reversal.
alter table public.supplier_payments
 add column if not exists reversed_at timestamptz,
 add column if not exists reversed_by uuid references auth.users(id) on delete restrict,
 add column if not exists reversal_reason text;
alter table public.supplier_payments
 add constraint supplier_payments_reversal_fields_check
 check (
  (reversed_at is null and reversed_by is null and reversal_reason is null)
  or (reversed_at is not null and reversed_by is not null and reversal_reason is not null and length(btrim(reversal_reason)) between 5 and 500)
 );
revoke update,delete on public.supplier_payments from authenticated;
drop policy if exists "Admins update supplier payments" on public.supplier_payments;
drop policy if exists "Admins delete supplier payments" on public.supplier_payments;

create or replace function public.guard_supplier_payment_immutability()
returns trigger language plpgsql security definer set search_path='' as $func$
begin
 if tg_op='DELETE' then raise exception 'Supplier payment records cannot be deleted; reverse the record instead'; end if;
 if row(new.id,new.business_id,new.supplier_id,new.purchase_order_id,new.amount,new.payment_method,new.reference,new.notes,new.paid_at,new.created_by,new.created_at)
    is distinct from row(old.id,old.business_id,old.supplier_id,old.purchase_order_id,old.amount,old.payment_method,old.reference,old.notes,old.paid_at,old.created_by,old.created_at) then
  raise exception 'Original supplier payment details are immutable';
 end if;
 if old.reversed_at is not null then raise exception 'Supplier payment has already been reversed'; end if;
 if new.reversed_at is null or new.reversed_by is null or new.reversal_reason is null or length(btrim(new.reversal_reason)) not between 5 and 500 then raise exception 'A valid reversal reason is required'; end if;
 if new.reversed_by is distinct from auth.uid() or not public.has_business_role(old.business_id,array['owner','admin']) then raise exception 'Only a workspace owner or admin can reverse a supplier payment'; end if;
 return new;
end;
$func$;
revoke all on function public.guard_supplier_payment_immutability() from public,anon,authenticated;
drop trigger if exists guard_supplier_payment_immutability on public.supplier_payments;
create trigger guard_supplier_payment_immutability before update or delete on public.supplier_payments for each row execute function public.guard_supplier_payment_immutability();

create or replace function public.reverse_supplier_payment(p_payment_id uuid,p_reason text)
returns timestamptz language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); payment public.supplier_payments%rowtype; reversal_time timestamptz;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 5 and 500 then raise exception 'Enter a reversal reason (5–500 characters)'; end if;
 select * into payment from public.supplier_payments where id=p_payment_id for update;
 if not found then raise exception 'Supplier payment not found'; end if;
 if not public.has_business_role(payment.business_id,array['owner','admin']) then raise exception 'Only a workspace owner or admin can reverse a supplier payment'; end if;
 if payment.reversed_at is not null then raise exception 'Supplier payment has already been reversed'; end if;
 reversal_time:=now();
 update public.supplier_payments set reversed_at=reversal_time,reversed_by=actor,reversal_reason=btrim(p_reason) where id=p_payment_id;
 return reversal_time;
end;
$func$;
revoke all on function public.reverse_supplier_payment(uuid,text) from public,anon;
grant execute on function public.reverse_supplier_payment(uuid,text) to authenticated;


-- A reversed payment no longer counts toward a purchase order's paid total.
create or replace function public.validate_supplier_payment_links()
returns trigger language plpgsql security invoker set search_path='' as $func$
declare s_business uuid; po_supplier uuid; po_business uuid; po_status text; po_total numeric(14,2); already_paid numeric(14,2);
begin
 select business_id into s_business from public.suppliers where id=new.supplier_id;
 if s_business is null or s_business<>new.business_id then raise exception 'Supplier must belong to this business'; end if;
 if new.purchase_order_id is not null then
  select supplier_id,business_id,status into po_supplier,po_business,po_status from public.purchase_orders where id=new.purchase_order_id for update;
  if po_supplier is null or po_supplier<>new.supplier_id or po_business<>new.business_id then raise exception 'Purchase order must belong to the selected supplier and business'; end if;
  if po_status<>'received' then raise exception 'Supplier payments can only be linked to received purchase orders'; end if;
  select coalesce(sum(quantity*unit_cost),0) into po_total from public.purchase_order_items where purchase_order_id=new.purchase_order_id;
  select coalesce(sum(amount),0) into already_paid from public.supplier_payments where purchase_order_id=new.purchase_order_id and reversed_at is null and id<>coalesce(new.id,'00000000-0000-0000-0000-000000000000'::uuid);
  if already_paid+new.amount>po_total then raise exception 'Payment exceeds the remaining purchase order balance (remaining: %)',greatest(po_total-already_paid,0); end if;
 end if;
 return new;
end;
$func$;
