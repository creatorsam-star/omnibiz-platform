-- OmniBiz subscription catalogue and workspace billing foundation.
create table if not exists public.subscription_plans (
 code text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
 name text not null,
 description text not null default '',
 currency text not null default 'NGN' check (currency='NGN'),
 monthly_price_minor bigint check (monthly_price_minor is null or monthly_price_minor>=0),
 daily_ai_credits integer not null default 5 check (daily_ai_credits>=0),
 max_team_members integer check (max_team_members is null or max_team_members>=1),
 features jsonb not null default '[]'::jsonb check (jsonb_typeof(features)='array'),
 is_public boolean not null default false,
 sort_order integer not null default 100,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
insert into public.subscription_plans(code,name,description,currency,monthly_price_minor,daily_ai_credits,max_team_members,features,is_public,sort_order)
values
 ('free','Free','A no-cost starter workspace.','NGN',0,5,2,'["Products and orders","Customer records","Basic reports","5 daily AI credits"]'::jsonb,true,10),
 ('starter','Starter','More daily AI credits and a team of up to five members.','NGN',280000,25,5,'["Everything in Free","25 daily AI credits","Up to 5 team members"]'::jsonb,true,20),
 ('growth','Growth','Higher daily AI allowance and no fixed team-member cap.','NGN',420000,100,null,'["Everything in Starter","100 daily AI credits","Unlimited team members"]'::jsonb,true,30)
on conflict(code) do update set name=excluded.name,description=excluded.description,daily_ai_credits=excluded.daily_ai_credits,max_team_members=excluded.max_team_members,features=excluded.features,is_public=excluded.is_public,sort_order=excluded.sort_order,updated_at=now();

create table if not exists public.business_subscriptions (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null unique references public.businesses(id) on delete cascade,
 plan_code text not null references public.subscription_plans(code),
 status text not null default 'active' check (status in ('trialing','active','past_due','cancelled','paused')),
 current_period_start timestamptz not null default now(),
 current_period_end timestamptz,
 cancel_at_period_end boolean not null default false,
 provider text,
 provider_customer_id text,
 provider_subscription_id text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists business_subscriptions_plan_status_idx on public.business_subscriptions(plan_code,status);
create table if not exists public.subscription_invoices (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 subscription_id uuid references public.business_subscriptions(id) on delete set null,
 plan_code text not null references public.subscription_plans(code),
 amount_minor bigint not null check (amount_minor>=0),
 currency text not null default 'NGN' check (currency='NGN'),
 status text not null default 'pending' check (status in ('pending','paid','failed','refunded','cancelled')),
 provider text,
 provider_reference text,
 period_start timestamptz,
 period_end timestamptz,
 paid_at timestamptz,
 created_at timestamptz not null default now(),
 unique(provider,provider_reference)
);
create index if not exists subscription_invoices_business_created_idx on public.subscription_invoices(business_id,created_at desc);
alter table public.subscription_plans enable row level security;
alter table public.business_subscriptions enable row level security;
alter table public.subscription_invoices enable row level security;
revoke all on public.subscription_plans,public.business_subscriptions,public.subscription_invoices from anon,authenticated;
grant select on public.subscription_plans to authenticated;
grant select on public.business_subscriptions,public.subscription_invoices to authenticated;
grant all on public.subscription_plans,public.business_subscriptions,public.subscription_invoices to service_role;
drop policy if exists "Signed-in users read public subscription plans" on public.subscription_plans;
create policy "Signed-in users read public subscription plans" on public.subscription_plans for select to authenticated using (is_public=true);
drop policy if exists "Workspace members read their subscription" on public.business_subscriptions;
create policy "Workspace members read their subscription" on public.business_subscriptions for select to authenticated using (has_business_role(business_id,array['owner','admin','staff','viewer']));
drop policy if exists "Workspace members read their billing history" on public.subscription_invoices;
create policy "Workspace members read their billing history" on public.subscription_invoices for select to authenticated using (has_business_role(business_id,array['owner','admin','staff','viewer']));
create or replace function public.create_free_business_subscription()
returns trigger language plpgsql security definer set search_path='' as $
begin
 insert into public.business_subscriptions(business_id,plan_code,status) values(new.id,'free','active') on conflict(business_id) do nothing;
 return new;
end;
$$;
revoke all on function public.create_free_business_subscription() from public,anon,authenticated;
drop trigger if exists create_free_business_subscription on public.businesses;
create trigger create_free_business_subscription after insert on public.businesses for each row execute function public.create_free_business_subscription();
insert into public.business_subscriptions(business_id,plan_code,status) select id,'free','active' from public.businesses on conflict(business_id) do nothing;


-- Paid plan entitlements: sync plan limits and AI allowances; downgrade automatically at expiry.
create or replace function private.refresh_business_subscription_entitlements(p_business_id uuid)
returns text language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); v_plan text; v_status text; v_end timestamptz; v_daily integer;
begin
 if actor is null or not exists(select 1 from public.business_members m where m.business_id=p_business_id and m.user_id=actor) then raise exception 'Workspace access denied' using errcode='42501'; end if;
 select bs.plan_code,bs.status,bs.current_period_end,sp.daily_ai_credits into v_plan,v_status,v_end,v_daily from public.business_subscriptions bs join public.subscription_plans sp on sp.code=bs.plan_code where bs.business_id=p_business_id for update of bs;
 if not found then raise exception 'Workspace subscription is missing'; end if;
 if v_plan<>'free' and (v_status<>'active' or v_end is null or v_end<=now()) then
  update public.business_subscriptions set plan_code='free',status='active',current_period_start=now(),current_period_end=null,cancel_at_period_end=false,provider=null,provider_customer_id=null,provider_subscription_id=null,updated_at=now() where business_id=p_business_id;
  v_plan:='free'; select daily_ai_credits into v_daily from public.subscription_plans where code='free'; v_end:=null;
 end if;
 insert into public.ai_credit_wallets(business_id,plan_code,subscription_status,daily_allowance,current_period_end,provider,provider_customer_id,provider_subscription_id)
 values(p_business_id,v_plan,'active',coalesce(v_daily,5),v_end,case when v_plan='free' then null else 'wallet' end,case when v_plan='free' then null else actor::text end,null)
 on conflict(business_id) do update set plan_code=excluded.plan_code,subscription_status='active',daily_allowance=excluded.daily_allowance,current_period_end=excluded.current_period_end,provider=excluded.provider,provider_customer_id=excluded.provider_customer_id,provider_subscription_id=excluded.provider_subscription_id,updated_at=now();
 return v_plan;
end;
$func$;
revoke all on function private.refresh_business_subscription_entitlements(uuid) from public,anon,authenticated;

-- claim_daily_ai_credits and consume_ai_credits call the private entitlement refresh before using the wallet.
-- Workspace invitations also refresh the plan and enforce max_team_members at both invitation and acceptance.


-- Wallet-funded prepaid subscription: one month, no auto-renew, and synchronize AI entitlements.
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
 insert into public.subscription_invoices(business_id,subscription_id,plan_code,amount_minor,currency,status,provider,provider_reference,period_start,period_end,paid_at)
 values(p_business_id,v_subscription_id,p_plan_code,v_price,'NGN','paid','wallet',v_reference,now(),v_end,now()) returning id into v_invoice;
 update public.business_subscriptions set plan_code=p_plan_code,status='active',current_period_start=now(),current_period_end=v_end,cancel_at_period_end=false,provider='wallet',provider_customer_id=v_user::text,provider_subscription_id=null,updated_at=now() where id=v_subscription_id;
 insert into public.ai_credit_wallets(business_id,plan_code,subscription_status,daily_allowance,current_period_end,provider,provider_customer_id,provider_subscription_id)
 values(p_business_id,p_plan_code,'active',v_daily,v_end,'wallet',v_user::text,null)
 on conflict(business_id) do update set plan_code=excluded.plan_code,subscription_status='active',daily_allowance=excluded.daily_allowance,current_period_end=excluded.current_period_end,provider='wallet',provider_customer_id=excluded.provider_customer_id,provider_subscription_id=null,updated_at=now();
 return query select v_invoice,v_price,v_balance,v_end;
end;
$func$;
revoke all on function public.subscribe_business_with_wallet(uuid,text) from public,anon;
grant execute on function public.subscribe_business_with_wallet(uuid,text) to authenticated;
