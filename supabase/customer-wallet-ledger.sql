-- OmniBiz customer wallet, immutable ledger, order refunds and wallet-funded workspace subscriptions.
-- Applied to Supabase on 2026-12-03. Keep this file as the reproducible schema reference.

create table if not exists public.customer_wallets (
 user_id uuid primary key references auth.users(id) on delete restrict,
 currency text not null default 'NGN' check(currency='NGN'),
 balance_minor bigint not null default 0 check(balance_minor>=0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.customer_wallet_transactions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete restrict,
 entry_type text not null check(entry_type in ('topup','purchase','refund','adjustment')),
 amount_minor bigint not null check(amount_minor>0),
 currency text not null default 'NGN' check(currency='NGN'),
 direction text not null check(direction in ('credit','debit')),
 reference text not null unique,
 related_order_id uuid references public.orders(id) on delete restrict,
 description text not null default '', created_at timestamptz not null default now()
);
create index if not exists customer_wallet_transactions_user_created_idx on public.customer_wallet_transactions(user_id,created_at desc);
create table if not exists public.customer_wallet_topups (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete restrict,
 amount_minor bigint not null check(amount_minor between 10000 and 500000000),
 currency text not null default 'NGN' check(currency='NGN'),
 reference text not null unique,
 status text not null default 'pending' check(status in ('pending','paid','failed','expired')),
 provider text not null default 'paystack', paid_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists customer_wallet_topups_user_created_idx on public.customer_wallet_topups(user_id,created_at desc);
alter table public.customer_wallets enable row level security;
alter table public.customer_wallet_transactions enable row level security;
alter table public.customer_wallet_topups enable row level security;
revoke all on public.customer_wallets,public.customer_wallet_transactions,public.customer_wallet_topups from public,anon,authenticated;
grant select on public.customer_wallets,public.customer_wallet_transactions,public.customer_wallet_topups to authenticated;
grant all on public.customer_wallets,public.customer_wallet_transactions,public.customer_wallet_topups to service_role;
drop policy if exists "Users read own wallet" on public.customer_wallets;
create policy "Users read own wallet" on public.customer_wallets for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists "Users read own wallet transactions" on public.customer_wallet_transactions;
create policy "Users read own wallet transactions" on public.customer_wallet_transactions for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists "Users read own wallet topups" on public.customer_wallet_topups;
create policy "Users read own wallet topups" on public.customer_wallet_topups for select to authenticated using(user_id=(select auth.uid()));

create or replace function public.prevent_wallet_ledger_mutation()
returns trigger language plpgsql set search_path='' as $func$
begin raise exception 'Wallet ledger entries are immutable'; end;
$func$;
revoke all on function public.prevent_wallet_ledger_mutation() from public,anon,authenticated;
drop trigger if exists customer_wallet_transactions_immutable on public.customer_wallet_transactions;
create trigger customer_wallet_transactions_immutable before update or delete on public.customer_wallet_transactions for each row execute function public.prevent_wallet_ledger_mutation();

create or replace function public.get_customer_wallet()
returns table(currency text,balance_minor bigint)
language plpgsql security definer set search_path='' as $func$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 insert into public.customer_wallets(user_id) values(auth.uid()) on conflict(user_id) do nothing;
 return query select w.currency,w.balance_minor from public.customer_wallets w where w.user_id=auth.uid();
end;
$func$;
revoke all on function public.get_customer_wallet() from public,anon;
grant execute on function public.get_customer_wallet() to authenticated;

create or replace function public.debit_customer_wallet(p_amount_minor bigint,p_reference text,p_order_id uuid,p_description text default 'Marketplace purchase')
returns bigint language plpgsql security definer set search_path='' as $func$
declare v_user uuid:=auth.uid(); v_balance bigint; v_existing public.customer_wallet_transactions%rowtype;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 if p_amount_minor is null or p_amount_minor<=0 or p_reference is null or length(p_reference)>100 then raise exception 'Invalid debit'; end if;
 insert into public.customer_wallets(user_id) values(v_user) on conflict(user_id) do nothing;
 select * into v_existing from public.customer_wallet_transactions where reference=p_reference;
 if found then
  if v_existing.user_id<>v_user or v_existing.direction<>'debit' or v_existing.amount_minor<>p_amount_minor or v_existing.related_order_id is distinct from p_order_id then raise exception 'Wallet reference conflict'; end if;
  select balance_minor into v_balance from public.customer_wallets where user_id=v_user; return v_balance;
 end if;
 select balance_minor into v_balance from public.customer_wallets where user_id=v_user for update;
 if v_balance<p_amount_minor then raise exception 'Insufficient wallet balance'; end if;
 update public.customer_wallets set balance_minor=balance_minor-p_amount_minor,updated_at=now() where user_id=v_user returning balance_minor into v_balance;
 insert into public.customer_wallet_transactions(user_id,entry_type,amount_minor,direction,reference,related_order_id,description)
 values(v_user,'purchase',p_amount_minor,'debit',p_reference,p_order_id,coalesce(p_description,'Marketplace purchase'));
 return v_balance;
end;
$func$;
revoke all on function public.debit_customer_wallet(bigint,text,uuid,text) from public,anon;
grant execute on function public.debit_customer_wallet(bigint,text,uuid,text) to authenticated;

create or replace function public.credit_customer_wallet(p_user_id uuid,p_amount_minor bigint,p_reference text,p_description text default 'Wallet deposit')
returns bigint language plpgsql security definer set search_path='' as $func$
declare v_balance bigint;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Service role required'; end if;
 if p_user_id is null or p_amount_minor is null or p_amount_minor<=0 or p_reference is null or length(p_reference)>100 then raise exception 'Invalid credit'; end if;
 insert into public.customer_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
 if exists(select 1 from public.customer_wallet_transactions where reference=p_reference) then
  select balance_minor into v_balance from public.customer_wallets where user_id=p_user_id; return v_balance;
 end if;
 update public.customer_wallets set balance_minor=balance_minor+p_amount_minor,updated_at=now() where user_id=p_user_id returning balance_minor into v_balance;
 insert into public.customer_wallet_transactions(user_id,entry_type,amount_minor,direction,reference,description)
 values(p_user_id,'topup',p_amount_minor,'credit',p_reference,coalesce(p_description,'Wallet deposit'));
 return v_balance;
end;
$func$;
revoke all on function public.credit_customer_wallet(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.credit_customer_wallet(uuid,bigint,text,text) to service_role;

create or replace function public.refund_wallet_purchase_on_order_cancel()
returns trigger language plpgsql security definer set search_path='' as $func$
declare v_purchase public.customer_wallet_transactions%rowtype; v_balance bigint; v_ref text;
begin
 if old.status is distinct from new.status and new.status='cancelled' then
  select * into v_purchase from public.customer_wallet_transactions where related_order_id=new.id and direction='debit' and entry_type='purchase' limit 1;
  if found then
   v_ref:='OBW-REFUND-'||new.id::text;
   if not exists(select 1 from public.customer_wallet_transactions where reference=v_ref) then
    insert into public.customer_wallets(user_id) values(v_purchase.user_id) on conflict(user_id) do nothing;
    update public.customer_wallets set balance_minor=balance_minor+v_purchase.amount_minor,updated_at=now() where user_id=v_purchase.user_id returning balance_minor into v_balance;
    insert into public.customer_wallet_transactions(user_id,entry_type,amount_minor,direction,reference,related_order_id,description)
    values(v_purchase.user_id,'refund',v_purchase.amount_minor,'credit',v_ref,new.id,'Automatic wallet refund for cancelled order '||new.reference);
   end if;
  end if;
 end if;
 return new;
end;
$func$;
revoke all on function public.refund_wallet_purchase_on_order_cancel() from public,anon,authenticated;
drop trigger if exists refund_wallet_purchase_on_order_cancel on public.orders;
create trigger refund_wallet_purchase_on_order_cancel after update of status on public.orders for each row execute function public.refund_wallet_purchase_on_order_cancel();

create or replace function public.subscribe_business_with_wallet(p_business_id uuid,p_plan_code text)
returns table(invoice_id uuid,amount_minor bigint,new_balance_minor bigint,period_end timestamptz)
language plpgsql security definer set search_path='' as $func$
declare v_user uuid:=auth.uid(); v_price bigint; v_currency text; v_subscription_id uuid; v_invoice uuid; v_reference text; v_end timestamptz; v_balance bigint;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 if p_business_id is null or p_plan_code is null then raise exception 'Business and plan are required'; end if;
 if not public.has_business_role(p_business_id,array['owner','admin']) then raise exception 'Only workspace owners or admins can subscribe'; end if;
 select monthly_price_minor,currency into v_price,v_currency from public.subscription_plans where code=p_plan_code and is_public=true;
 if not found or v_price is null or v_price<=0 then raise exception 'This premium plan is not available for purchase yet'; end if;
 if v_currency<>'NGN' then raise exception 'Unsupported subscription currency'; end if;
 insert into public.customer_wallets(user_id) values(v_user) on conflict(user_id) do nothing;
 select balance_minor into v_balance from public.customer_wallets where user_id=v_user for update;
 if v_balance<v_price then raise exception 'Insufficient wallet balance'; end if;
 select id into v_subscription_id from public.business_subscriptions where business_id=p_business_id for update;
 if v_subscription_id is null then raise exception 'Workspace subscription is missing'; end if;
 v_end:=now()+interval '1 month';
 v_reference:='OMNI-SUB-'||replace(gen_random_uuid()::text,'-','');
 v_balance:=public.debit_customer_wallet(v_price,'OMNI-WALLET-'||v_reference,null,'OmniBiz premium subscription: '||p_plan_code);
 insert into public.subscription_invoices(business_id,subscription_id,plan_code,amount_minor,currency,status,provider,provider_reference,period_start,period_end,paid_at)
 values(p_business_id,v_subscription_id,p_plan_code,v_price,'NGN','paid','wallet',v_reference,now(),v_end,now()) returning id into v_invoice;
 update public.business_subscriptions set plan_code=p_plan_code,status='active',current_period_start=now(),current_period_end=v_end,cancel_at_period_end=false,provider='wallet',provider_customer_id=v_user::text,provider_subscription_id=null,updated_at=now() where id=v_subscription_id;
 return query select v_invoice,v_price,v_balance,v_end;
end;
$func$;
revoke all on function public.subscribe_business_with_wallet(uuid,text) from public,anon;
grant execute on function public.subscribe_business_with_wallet(uuid,text) to authenticated;


-- Concurrency-safe wallet credits: claim the unique ledger reference before changing balance.
create or replace function public.credit_customer_wallet(p_user_id uuid,p_amount_minor bigint,p_reference text,p_description text default 'Wallet deposit')
returns bigint language plpgsql security definer set search_path='' as $func$
declare v_balance bigint; inserted_id uuid; existing public.customer_wallet_transactions%rowtype;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Service role required'; end if;
 if p_user_id is null or p_amount_minor is null or p_amount_minor<=0 or p_reference is null or length(p_reference)>100 then raise exception 'Invalid credit'; end if;
 insert into public.customer_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
 insert into public.customer_wallet_transactions(user_id,entry_type,amount_minor,direction,reference,description)
 values(p_user_id,'topup',p_amount_minor,'credit',p_reference,coalesce(p_description,'Wallet deposit'))
 on conflict(reference) do nothing returning id into inserted_id;
 if inserted_id is null then
  select * into existing from public.customer_wallet_transactions where reference=p_reference;
  if not found or existing.user_id<>p_user_id or existing.entry_type<>'topup' or existing.direction<>'credit' or existing.amount_minor<>p_amount_minor then raise exception 'Wallet credit reference conflict'; end if;
  select balance_minor into v_balance from public.customer_wallets where user_id=p_user_id; return v_balance;
 end if;
 update public.customer_wallets set balance_minor=balance_minor+p_amount_minor,updated_at=now() where user_id=p_user_id returning balance_minor into v_balance;
 return v_balance;
end;
$func$;
revoke all on function public.credit_customer_wallet(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.credit_customer_wallet(uuid,bigint,text,text) to service_role;

-- A wallet order debit must belong to the signed-in email and can only debit one time per order.
create unique index if not exists customer_wallet_one_purchase_debit_per_order on public.customer_wallet_transactions(related_order_id) where entry_type='purchase' and direction='debit' and related_order_id is not null;
create or replace function public.debit_customer_wallet(p_amount_minor bigint,p_reference text,p_order_id uuid,p_description text default 'Marketplace purchase')
returns bigint language plpgsql security definer set search_path='' as $func$
declare v_user uuid:=auth.uid(); v_balance bigint; v_existing public.customer_wallet_transactions%rowtype; order_email text; order_status text;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 if p_amount_minor is null or p_amount_minor<=0 or p_reference is null or length(p_reference)>100 then raise exception 'Invalid debit'; end if;
 insert into public.customer_wallets(user_id) values(v_user) on conflict(user_id) do nothing;
 select * into v_existing from public.customer_wallet_transactions where reference=p_reference;
 if found then
  if v_existing.user_id<>v_user or v_existing.direction<>'debit' or v_existing.amount_minor<>p_amount_minor or v_existing.related_order_id is distinct from p_order_id then raise exception 'Wallet reference conflict'; end if;
  select balance_minor into v_balance from public.customer_wallets where user_id=v_user; return v_balance;
 end if;
 if p_order_id is not null then
  if p_reference<>'OBW-ORDER-'||p_order_id::text then raise exception 'Invalid order wallet reference'; end if;
  select lower(c.email),o.status into order_email,order_status from public.orders o join public.customers c on c.id=o.customer_id where o.id=p_order_id and o.business_id is not null for update of o;
  if not found or order_status<>'pending' or order_email is distinct from lower(coalesce(auth.jwt()->>'email','')) then raise exception 'This order does not belong to your signed-in customer account or is no longer payable'; end if;
 else
  if p_reference not like 'OMNI-WALLET-OMNI-SUB-%' or coalesce(p_description,'') not like 'OmniBiz premium subscription:%' then raise exception 'Wallet debit is only available for an order or premium subscription'; end if;
 end if;
 select balance_minor into v_balance from public.customer_wallets where user_id=v_user for update;
 if v_balance<p_amount_minor then raise exception 'Insufficient wallet balance'; end if;
 update public.customer_wallets set balance_minor=balance_minor-p_amount_minor,updated_at=now() where user_id=v_user returning balance_minor into v_balance;
 insert into public.customer_wallet_transactions(user_id,entry_type,amount_minor,direction,reference,related_order_id,description) values(v_user,'purchase',p_amount_minor,'debit',p_reference,p_order_id,coalesce(p_description,'Marketplace purchase'));
 return v_balance;
end;
$func$;
revoke all on function public.debit_customer_wallet(bigint,text,uuid,text) from public,anon;
grant execute on function public.debit_customer_wallet(bigint,text,uuid,text) to authenticated;


-- Wallet subscription purchase also provisions the selected AI daily allowance.
create or replace function public.subscribe_business_with_wallet(p_business_id uuid,p_plan_code text)
returns table(invoice_id uuid,amount_minor bigint,new_balance_minor bigint,period_end timestamptz)
language plpgsql security definer set search_path='' as $func$
declare v_user uuid:=auth.uid(); v_price bigint; v_currency text; v_subscription_id uuid; v_invoice uuid; v_reference text; v_end timestamptz; v_balance bigint; v_current_plan text; v_current_end timestamptz; v_daily integer;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 if p_business_id is null or p_plan_code is null then raise exception 'Business and plan are required'; end if;
 if not public.has_business_role(p_business_id,array['owner','admin']) then raise exception 'Only workspace owners or admins can subscribe'; end if;
 select monthly_price_minor,currency,daily_ai_credits into v_price,v_currency,v_daily from public.subscription_plans where code=p_plan_code and is_public=true;
 if not found or v_price is null or v_price<=0 then raise exception 'This premium plan is not available for purchase yet'; end if;
 if v_currency<>'NGN' then raise exception 'Unsupported subscription currency'; end if;
 select id,plan_code,current_period_end into v_subscription_id,v_current_plan,v_current_end from public.business_subscriptions where business_id=p_business_id for update;
 if v_subscription_id is null then raise exception 'Workspace subscription is missing'; end if;
 if v_current_plan<>'free' and v_current_end is not null and v_current_end>now() then raise exception 'Your current paid plan remains active until %. Plan changes are available after it expires.',v_current_end; end if;
 insert into public.customer_wallets(user_id) values(v_user) on conflict(user_id) do nothing;
 select balance_minor into v_balance from public.customer_wallets where user_id=v_user for update;
 if v_balance<v_price then raise exception 'Insufficient wallet balance'; end if;
 v_end:=now()+interval '1 month'; v_reference:='OMNI-SUB-'||replace(gen_random_uuid()::text,'-','');
 v_balance:=public.debit_customer_wallet(v_price,'OMNI-WALLET-'||v_reference,null,'OmniBiz premium subscription: '||p_plan_code);
 insert into public.subscription_invoices(business_id,subscription_id,plan_code,amount_minor,currency,status,provider,provider_reference,period_start,period_end,paid_at) values(p_business_id,v_subscription_id,p_plan_code,v_price,'NGN','paid','wallet',v_reference,now(),v_end,now()) returning id into v_invoice;
 update public.business_subscriptions set plan_code=p_plan_code,status='active',current_period_start=now(),current_period_end=v_end,cancel_at_period_end=false,provider='wallet',provider_customer_id=v_user::text,provider_subscription_id=null,updated_at=now() where id=v_subscription_id;
 insert into public.ai_credit_wallets(business_id,plan_code,subscription_status,daily_allowance,current_period_end,provider,provider_customer_id,provider_subscription_id) values(p_business_id,p_plan_code,'active',v_daily,v_end,'wallet',v_user::text,null)
 on conflict(business_id) do update set plan_code=excluded.plan_code,subscription_status='active',daily_allowance=excluded.daily_allowance,current_period_end=excluded.current_period_end,provider='wallet',provider_customer_id=excluded.provider_customer_id,provider_subscription_id=null,updated_at=now();
 return query select v_invoice,v_price,v_balance,v_end;
end;
$func$;
revoke all on function public.subscribe_business_with_wallet(uuid,text) from public,anon;
grant execute on function public.subscribe_business_with_wallet(uuid,text) to authenticated;


-- Published monthly plan prices: USD reference converted to fixed NGN prices.
update public.subscription_plans set monthly_price_minor=280000,currency='NGN',updated_at=now() where code='starter';
update public.subscription_plans set monthly_price_minor=420000,currency='NGN',updated_at=now() where code='growth';
