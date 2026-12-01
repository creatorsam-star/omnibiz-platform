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
 ('free','Free','A no-cost starter workspace.','NGN',0,5,2,'["Products and orders","Customer records","Basic reports","Five daily AI credits (provisional)"]'::jsonb,true,10),
 ('starter','Starter','Paid plan pricing will be announced before checkout opens.','NGN',null,25,5,'["Everything in Free","Expanded AI allowance","More team members","Advanced business tools"]'::jsonb,true,20),
 ('growth','Growth','Paid plan pricing will be announced before checkout opens.','NGN',null,100,null,'["Everything in Starter","Higher AI allowance","Larger team","Priority business tools"]'::jsonb,true,30)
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
returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.business_subscriptions(business_id,plan_code,status) values(new.id,'free','active') on conflict(business_id) do nothing;
 return new;
end;
$$;
revoke all on function public.create_free_business_subscription() from public,anon,authenticated;
drop trigger if exists create_free_business_subscription on public.businesses;
create trigger create_free_business_subscription after insert on public.businesses for each row execute function public.create_free_business_subscription();
insert into public.business_subscriptions(business_id,plan_code,status) select id,'free','active' from public.businesses on conflict(business_id) do nothing;
