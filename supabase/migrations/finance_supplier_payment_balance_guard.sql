-- Prevent linked supplier payments from exceeding a received purchase order.
-- The parent-row lock serializes concurrent payment attempts for the same order.
create or replace function public.validate_supplier_payment_links()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  s_business uuid;
  po_supplier uuid;
  po_business uuid;
  po_status text;
  po_total numeric(14,2);
  already_paid numeric(14,2);
begin
  select business_id into s_business from public.suppliers where id = new.supplier_id;
  if s_business is null or s_business <> new.business_id then
    raise exception 'Supplier must belong to this business';
  end if;

  if new.purchase_order_id is not null then
    select supplier_id, business_id, status
      into po_supplier, po_business, po_status
    from public.purchase_orders
    where id = new.purchase_order_id
    for update;

    if po_supplier is null or po_supplier <> new.supplier_id or po_business <> new.business_id then
      raise exception 'Purchase order must belong to the selected supplier and business';
    end if;
    if po_status <> 'received' then
      raise exception 'Supplier payments can only be linked to received purchase orders';
    end if;

    select coalesce(sum(quantity * unit_cost), 0)
      into po_total
    from public.purchase_order_items
    where purchase_order_id = new.purchase_order_id;

    select coalesce(sum(amount), 0)
      into already_paid
    from public.supplier_payments
    where purchase_order_id = new.purchase_order_id
      and reversed_at is null
      and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

    if already_paid + new.amount > po_total then
      raise exception 'Payment exceeds the remaining purchase order balance (remaining: %)', greatest(po_total - already_paid, 0);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists validate_supplier_payment_links on public.supplier_payments;
create trigger validate_supplier_payment_links
before insert or update on public.supplier_payments
for each row execute function public.validate_supplier_payment_links();
