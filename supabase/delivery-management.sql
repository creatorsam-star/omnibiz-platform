-- OmniBiz delivery management fields.
alter table public.orders
 add column if not exists delivery_status text not null default 'not_required',
 add column if not exists delivery_address text,
 add column if not exists delivery_note text,
 add column if not exists courier_name text,
 add column if not exists tracking_code text,
 add column if not exists dispatched_at timestamptz,
 add column if not exists delivered_at timestamptz;
do $$ begin
 if not exists(select 1 from pg_constraint where conrelid='public.orders'::regclass and conname='orders_delivery_status_check') then
  alter table public.orders add constraint orders_delivery_status_check
  check(delivery_status in ('not_required','pending','preparing','dispatched','delivered','failed','returned'));
 end if;
end $$;
create index if not exists orders_delivery_queue_idx on public.orders(business_id,delivery_status,created_at desc)
where delivery_status not in ('not_required','delivered','returned');