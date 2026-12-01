-- Supplier payment ledger for OmniBiz finance workspace.
create table if not exists public.supplier_payments (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 supplier_id uuid not null references public.suppliers(id) on delete restrict,
 purchase_order_id uuid references public.purchase_orders(id) on delete restrict,
 amount numeric(14,2) not null check (amount > 0),
 payment_method text not null default 'bank_transfer' check (payment_method in ('bank_transfer','card','cash','other')),
 reference text,
 notes text,
 paid_at timestamptz not null default now(),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create index if not exists supplier_payments_business_paid_idx on public.supplier_payments(business_id,paid_at desc);
create index if not exists supplier_payments_supplier_idx on public.supplier_payments(business_id,supplier_id,paid_at desc);
alter table public.supplier_payments enable row level security;
revoke all on public.supplier_payments from anon,authenticated;
grant select,insert,update,delete on public.supplier_payments to authenticated;
drop policy if exists "Workspace members read supplier payments" on public.supplier_payments;
create policy "Workspace members read supplier payments" on public.supplier_payments for select to authenticated using (has_business_role(business_id,array['owner','admin','staff','viewer']));
drop policy if exists "Operators create supplier payments" on public.supplier_payments;
create policy "Operators create supplier payments" on public.supplier_payments for insert to authenticated with check (has_business_role(business_id,array['owner','admin','staff']) and created_by=(select auth.uid()));
drop policy if exists "Admins update supplier payments" on public.supplier_payments;
create policy "Admins update supplier payments" on public.supplier_payments for update to authenticated using (has_business_role(business_id,array['owner','admin'])) with check (has_business_role(business_id,array['owner','admin']));
drop policy if exists "Admins delete supplier payments" on public.supplier_payments;
create policy "Admins delete supplier payments" on public.supplier_payments for delete to authenticated using (has_business_role(business_id,array['owner','admin']));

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
  select business_id into s_business
  from public.suppliers
  where id = new.supplier_id;
  if s_business is null or s_business <> new.business_id then
    raise exception 'Supplier must belong to this business';
  end if;

  if new.purchase_order_id is not null then
    -- Lock the parent order so concurrent payment attempts are checked serially.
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
