-- OmniBiz workspace AI credit wallet and usage ledger.
create table if not exists public.ai_credit_wallets (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 plan_code text not null default 'free' check (plan_code in ('free','starter','growth','pro','business')),
 subscription_status text not null default 'inactive' check (subscription_status in ('inactive','trialing','active','past_due','cancelled','expired')),
 daily_allowance integer not null default 5 check (daily_allowance between 0 and 100000),
 balance integer not null default 0 check (balance >= 0),
 last_daily_grant_date date,
 current_period_end timestamptz,
 provider text, provider_customer_id text, provider_subscription_id text,
 updated_at timestamptz not null default now()
);
alter table public.ai_credit_wallets drop constraint if exists ai_credit_wallets_plan_code_check;
alter table public.ai_credit_wallets add constraint ai_credit_wallets_plan_code_check check(plan_code in ('free','starter','growth','pro','business'));
create table if not exists public.ai_credit_ledger (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 amount integer not null check (amount <> 0),
 entry_type text not null check (entry_type in ('daily_grant','usage','subscription_grant','admin_adjustment','refund')),
 idempotency_key text not null,
 usage_type text,
 metadata jsonb not null default '{}'::jsonb,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 constraint ai_credit_ledger_idempotency unique (business_id,idempotency_key)
);
create index if not exists ai_credit_ledger_business_created_idx on public.ai_credit_ledger(business_id,created_at desc);
alter table public.ai_credit_wallets enable row level security;
alter table public.ai_credit_ledger enable row level security;
drop policy if exists "Workspace members can read AI credit wallet" on public.ai_credit_wallets;
create policy "Workspace members can read AI credit wallet" on public.ai_credit_wallets for select to authenticated
using (exists(select 1 from public.business_members m where m.business_id=ai_credit_wallets.business_id and m.user_id=(select auth.uid())));
drop policy if exists "Workspace members can read AI credit ledger" on public.ai_credit_ledger;
create policy "Workspace members can read AI credit ledger" on public.ai_credit_ledger for select to authenticated
using (exists(select 1 from public.business_members m where m.business_id=ai_credit_ledger.business_id and m.user_id=(select auth.uid())));
revoke all on public.ai_credit_wallets from anon,authenticated;
revoke all on public.ai_credit_ledger from anon,authenticated;
grant select on public.ai_credit_wallets to authenticated;
grant select on public.ai_credit_ledger to authenticated;
grant all on public.ai_credit_wallets to service_role;
grant all on public.ai_credit_ledger to service_role;

create or replace function public.claim_daily_ai_credits(p_business_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user_id uuid:=auth.uid();
 v_wallet public.ai_credit_wallets%rowtype;
 v_today date:=(now() at time zone 'utc')::date;
 v_granted integer:=0;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not exists(select 1 from public.business_members m where m.business_id=p_business_id and m.user_id=v_user_id) then
  raise exception 'Workspace access denied' using errcode='42501';
 end if;
 insert into public.ai_credit_wallets(business_id) values(p_business_id) on conflict(business_id) do nothing;
 select * into v_wallet from public.ai_credit_wallets where business_id=p_business_id for update;
 if v_wallet.last_daily_grant_date is distinct from v_today then
  v_granted:=v_wallet.daily_allowance;
  update public.ai_credit_wallets set balance=balance+v_granted,last_daily_grant_date=v_today,updated_at=now()
   where business_id=p_business_id returning * into v_wallet;
  if v_granted>0 then
   insert into public.ai_credit_ledger(business_id,amount,entry_type,idempotency_key,metadata,created_by)
   values(p_business_id,v_granted,'daily_grant','daily:'||v_today::text,jsonb_build_object('plan_code',v_wallet.plan_code),v_user_id)
   on conflict(business_id,idempotency_key) do nothing;
  end if;
 end if;
 return jsonb_build_object('balance',v_wallet.balance,'daily_allowance',v_wallet.daily_allowance,'plan_code',v_wallet.plan_code,'granted_today',v_granted,'date_utc',v_today);
end; $$;

create or replace function public.consume_ai_credits(p_business_id uuid,p_amount integer,p_usage_type text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user_id uuid:=auth.uid();
 v_wallet public.ai_credit_wallets%rowtype;
 v_existing public.ai_credit_ledger%rowtype;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_amount is null or p_amount<1 or p_amount>10000 then raise exception 'Invalid credit amount' using errcode='22023'; end if;
 if p_usage_type is null or length(trim(p_usage_type))<2 or length(p_usage_type)>60 then raise exception 'Invalid usage type' using errcode='22023'; end if;
 if p_idempotency_key is null or length(p_idempotency_key)<12 or length(p_idempotency_key)>128 then raise exception 'A valid idempotency key is required' using errcode='22023'; end if;
 if not exists(select 1 from public.business_members m where m.business_id=p_business_id and m.user_id=v_user_id and m.role in ('owner','admin','staff')) then
  raise exception 'Workspace role cannot use AI credits' using errcode='42501';
 end if;
 insert into public.ai_credit_wallets(business_id) values(p_business_id) on conflict(business_id) do nothing;
 select * into v_wallet from public.ai_credit_wallets where business_id=p_business_id for update;
 select * into v_existing from public.ai_credit_ledger where business_id=p_business_id and idempotency_key=p_idempotency_key;
 if found then
  if v_existing.amount <> -p_amount or v_existing.usage_type is distinct from p_usage_type then
   raise exception 'Idempotency key was already used for a different request' using errcode='22023';
  end if;
  return jsonb_build_object('ok',true,'already_processed',true,'balance',v_wallet.balance);
 end if;
 if v_wallet.balance<p_amount then return jsonb_build_object('ok',false,'reason','insufficient_credits','balance',v_wallet.balance); end if;
 update public.ai_credit_wallets set balance=balance-p_amount,updated_at=now() where business_id=p_business_id returning * into v_wallet;
 insert into public.ai_credit_ledger(business_id,amount,entry_type,idempotency_key,usage_type,metadata,created_by)
 values(p_business_id,-p_amount,'usage',p_idempotency_key,p_usage_type,jsonb_build_object('usage_type',p_usage_type),v_user_id);
 return jsonb_build_object('ok',true,'already_processed',false,'balance',v_wallet.balance);
end; $$;
revoke all on function public.claim_daily_ai_credits(uuid) from public,anon;
revoke all on function public.consume_ai_credits(uuid,integer,text,text) from public,anon;
grant execute on function public.claim_daily_ai_credits(uuid) to authenticated;
grant execute on function public.consume_ai_credits(uuid,integer,text,text) to authenticated;

-- Refresh plan entitlements before granting or consuming daily AI credits.
create or replace function public.claim_daily_ai_credits(p_business_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_user_id uuid:=auth.uid(); v_wallet public.ai_credit_wallets%rowtype; v_today date:=(now() at time zone 'utc')::date; v_granted integer:=0;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not exists(select 1 from public.business_members m where m.business_id=p_business_id and m.user_id=v_user_id) then raise exception 'Workspace access denied' using errcode='42501'; end if;
 perform private.refresh_business_subscription_entitlements(p_business_id);
 select * into v_wallet from public.ai_credit_wallets where business_id=p_business_id for update;
 if v_wallet.last_daily_grant_date is distinct from v_today then
  v_granted:=v_wallet.daily_allowance;
  update public.ai_credit_wallets set balance=balance+v_granted,last_daily_grant_date=v_today,updated_at=now() where business_id=p_business_id returning * into v_wallet;
  if v_granted>0 then insert into public.ai_credit_ledger(business_id,amount,entry_type,idempotency_key,metadata,created_by) values(p_business_id,v_granted,'daily_grant','daily:'||v_today::text,jsonb_build_object('plan_code',v_wallet.plan_code),v_user_id) on conflict(business_id,idempotency_key) do nothing; end if;
 end if;
 return jsonb_build_object('balance',v_wallet.balance,'daily_allowance',v_wallet.daily_allowance,'plan_code',v_wallet.plan_code,'granted_today',v_granted,'date_utc',v_today);
end;
$function$;
revoke all on function public.claim_daily_ai_credits(uuid) from public,anon;
grant execute on function public.claim_daily_ai_credits(uuid) to authenticated;

create or replace function public.consume_ai_credits(p_business_id uuid,p_amount integer,p_usage_type text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_user_id uuid:=auth.uid(); v_wallet public.ai_credit_wallets%rowtype; v_existing public.ai_credit_ledger%rowtype;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_amount is null or p_amount<1 or p_amount>10000 then raise exception 'Invalid credit amount' using errcode='22023'; end if;
 if p_usage_type is null or length(trim(p_usage_type))<2 or length(p_usage_type)>60 then raise exception 'Invalid usage type' using errcode='22023'; end if;
 if p_idempotency_key is null or length(p_idempotency_key)<12 or length(p_idempotency_key)>128 then raise exception 'A valid idempotency key is required' using errcode='22023'; end if;
 if not exists(select 1 from public.business_members m where m.business_id=p_business_id and m.user_id=v_user_id and m.role in ('owner','admin','staff')) then raise exception 'Workspace role cannot use AI credits' using errcode='42501'; end if;
 perform private.refresh_business_subscription_entitlements(p_business_id);
 select * into v_wallet from public.ai_credit_wallets where business_id=p_business_id for update;
 select * into v_existing from public.ai_credit_ledger where business_id=p_business_id and idempotency_key=p_idempotency_key;
 if found then
  if v_existing.amount<>-p_amount or v_existing.usage_type is distinct from p_usage_type then raise exception 'Idempotency key was already used for a different request' using errcode='22023'; end if;
  return jsonb_build_object('ok',true,'already_processed',true,'balance',v_wallet.balance);
 end if;
 if v_wallet.balance<p_amount then return jsonb_build_object('ok',false,'reason','insufficient_credits','balance',v_wallet.balance); end if;
 update public.ai_credit_wallets set balance=balance-p_amount,updated_at=now() where business_id=p_business_id returning * into v_wallet;
 insert into public.ai_credit_ledger(business_id,amount,entry_type,idempotency_key,usage_type,metadata,created_by) values(p_business_id,-p_amount,'usage',p_idempotency_key,p_usage_type,jsonb_build_object('usage_type',p_usage_type),v_user_id);
 return jsonb_build_object('ok',true,'already_processed',false,'balance',v_wallet.balance);
end;
$function$;
revoke all on function public.consume_ai_credits(uuid,integer,text,text) from public,anon;
grant execute on function public.consume_ai_credits(uuid,integer,text,text) to authenticated;
