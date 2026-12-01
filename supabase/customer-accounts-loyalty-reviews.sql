-- Customer accounts, loyalty ledger and moderated product reviews.
create table if not exists public.customer_loyalty_accounts (
 customer_id uuid primary key references public.customers(id) on delete cascade,
 business_id uuid not null references public.businesses(id) on delete cascade,
 points_balance bigint not null default 0 check(points_balance>=0),
 lifetime_points bigint not null default 0 check(lifetime_points>=0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(customer_id,business_id));
create table if not exists public.customer_loyalty_ledger (
 id uuid primary key default gen_random_uuid(),business_id uuid not null references public.businesses(id) on delete cascade,
 customer_id uuid not null references public.customers(id) on delete cascade,
 payment_id uuid references public.payment_records(id) on delete set null,
 points integer not null check(points<>0),reason text not null check(length(reason) between 2 and 200),
 created_at timestamptz not null default now(),unique(payment_id));
create index if not exists customer_loyalty_ledger_customer_idx on public.customer_loyalty_ledger(customer_id,created_at desc);
create table if not exists public.product_reviews (
 id uuid primary key default gen_random_uuid(),business_id uuid not null references public.businesses(id) on delete cascade,
 customer_id uuid not null references public.customers(id) on delete cascade,
 order_id uuid not null references public.orders(id) on delete cascade,
 order_item_id uuid not null references public.order_items(id) on delete cascade,
 product_id uuid references public.products(id) on delete set null,
 rating integer not null check(rating between 1 and 5),review_text text check(review_text is null or length(review_text)<=1200),
 moderation_status text not null default 'pending' check(moderation_status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(order_item_id));
create index if not exists product_reviews_public_idx on public.product_reviews(product_id,created_at desc) where moderation_status='approved';
create index if not exists product_reviews_business_idx on public.product_reviews(business_id,moderation_status,created_at desc);
alter table public.customer_loyalty_accounts enable row level security;
alter table public.customer_loyalty_ledger enable row level security;
alter table public.product_reviews enable row level security;
revoke all on public.customer_loyalty_accounts,public.customer_loyalty_ledger,public.product_reviews from anon,authenticated;
grant all on public.customer_loyalty_accounts,public.customer_loyalty_ledger,public.product_reviews to service_role;
create policy "Workspace managers view loyalty" on public.customer_loyalty_accounts for select to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Workspace managers view loyalty ledger" on public.customer_loyalty_ledger for select to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Workspace managers view reviews" on public.product_reviews for select to authenticated using(public.has_business_role(business_id,array['owner','admin','staff']));
create policy "Workspace managers update reviews" on public.product_reviews for update to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
grant select on public.customer_loyalty_accounts,public.customer_loyalty_ledger,public.product_reviews to authenticated;
grant update(moderation_status) on public.product_reviews to authenticated;
create or replace function public.award_customer_loyalty_points()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $
declare v_customer uuid; v_points integer; v_ledger_id uuid; v_prior_points integer;
begin
 if new.status='refunded' and tg_op='UPDATE' and old.status='verified' then
  select id,points,customer_id into v_ledger_id,v_prior_points,v_customer from public.customer_loyalty_ledger
  where payment_id=new.id and points>0;
  if v_ledger_id is not null then
   update public.customer_loyalty_ledger set points=-v_prior_points,reason='Points reversed after refund' where id=v_ledger_id;
   update public.customer_loyalty_accounts set points_balance=greatest(0,points_balance-v_prior_points),updated_at=now()
   where customer_id=v_customer and business_id=new.business_id;
  end if;
 elsif new.status='verified' and (tg_op='INSERT' or old.status is distinct from 'verified') and new.order_id is not null then
  select o.customer_id into v_customer from public.orders o where o.id=new.order_id and o.business_id=new.business_id;
  if v_customer is not null then
   v_points:=floor(new.amount/100)::integer;
   if v_points>0 then
    insert into public.customer_loyalty_ledger(business_id,customer_id,payment_id,points,reason)
    values(new.business_id,v_customer,new.id,v_points,'Points for verified payment')
    on conflict(payment_id) do nothing returning id into v_ledger_id;
    if v_ledger_id is not null then
     insert into public.customer_loyalty_accounts(customer_id,business_id,points_balance,lifetime_points)
     values(v_customer,new.business_id,v_points,v_points)
     on conflict(customer_id) do update set points_balance=public.customer_loyalty_accounts.points_balance+excluded.points_balance,
      lifetime_points=public.customer_loyalty_accounts.lifetime_points+excluded.lifetime_points,updated_at=now();
    end if;
   end if;
  end if;
 end if; return new;
end; $;
revoke all on function public.award_customer_loyalty_points() from public,anon,authenticated;
drop trigger if exists award_customer_loyalty_after_payment on public.payment_records;
create trigger award_customer_loyalty_after_payment after insert or update of status on public.payment_records for each row execute function public.award_customer_loyalty_points();