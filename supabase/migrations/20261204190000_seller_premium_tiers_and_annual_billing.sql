alter table public.subscription_plans
  add column if not exists annual_price_minor bigint
  check (annual_price_minor is null or annual_price_minor >= 0);

update public.subscription_plans
set name='Pro',
    description='For growing sellers who want more control, automation and insight.',
    monthly_price_minor=300000,
    annual_price_minor=3000000,
    daily_ai_credits=50,
    max_team_members=3,
    features='["Everything in Free","Advanced sales analytics and reports","AI product descriptions and marketing captions","AI advertisement copy","Advanced inventory and low-stock alerts","Customer management and customer insights","Promotional campaign tools","Automated sales reports","Abandoned-cart recovery tools","Custom storefront themes","Up to 3 team members","50 daily AI credits"]'::jsonb,
    sort_order=20,
    updated_at=now()
where code='starter';

update public.subscription_plans
set name='Business',
    description='For established sellers managing larger teams and multiple sales channels.',
    monthly_price_minor=750000,
    annual_price_minor=7500000,
    daily_ai_credits=150,
    max_team_members=10,
    features='["Everything in Pro","Advanced business analytics and product insights","AI business assistant tools","Advanced inventory and stock forecasting","Customer relationship management tools","Marketing campaign management","Abandoned-cart recovery tools","Custom storefront branding and themes","Staff accounts and role management (up to 10)","Priority support eligibility","150 daily AI credits"]'::jsonb,
    sort_order=30,
    updated_at=now()
where code='growth';

update public.subscription_plans
set annual_price_minor=0,
    name='Free',
    description='A no-cost starter workspace for new sellers.',
    features='["Online storefront","Product and order management","Customer records","Basic sales reports","Basic inventory tracking","2 team members","5 daily AI credits"]'::jsonb,
    updated_at=now()
where code='free';

create or replace function public.subscribe_business_with_wallet(
  p_business_id uuid,
  p_plan_code text,
  p_billing_interval text
)
returns table(invoice_id uuid, amount_minor bigint, new_balance_minor bigint, period_end timestamptz)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_price bigint;
  v_currency text;
  v_subscription_id uuid;
  v_invoice uuid;
  v_reference text;
  v_end timestamptz;
  v_balance bigint;
  v_current_plan text;
  v_current_end timestamptz;
  v_daily integer;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_business_id is null or p_plan_code is null then raise exception 'Business and plan are required'; end if;
  if p_billing_interval not in ('month','year') then raise exception 'Choose monthly or annual billing'; end if;
  if not public.has_business_role(p_business_id,array['owner','admin']) then
    raise exception 'Only workspace owners or admins can subscribe' using errcode='42501';
  end if;
  select case when p_billing_interval='year' then annual_price_minor else monthly_price_minor end,
         currency,daily_ai_credits
    into v_price,v_currency,v_daily
    from public.subscription_plans
   where code=p_plan_code and is_public=true;
  if not found or v_price is null or v_price<=0 then raise exception 'This plan is not available for purchase yet'; end if;
  if v_currency<>'NGN' then raise exception 'Unsupported subscription currency'; end if;
  select id,plan_code,current_period_end
    into v_subscription_id,v_current_plan,v_current_end
    from public.business_subscriptions
   where business_id=p_business_id for update;
  if v_subscription_id is null then raise exception 'Workspace subscription is missing'; end if;
  if v_current_plan<>'free' and v_current_end is not null and v_current_end>now() then
    raise exception 'Your current paid plan remains active until %. Plan changes are available after it expires.',v_current_end;
  end if;
  insert into public.customer_wallets(user_id) values(v_user) on conflict(user_id) do nothing;
  select balance_minor into v_balance from public.customer_wallets where user_id=v_user for update;
  if v_balance<v_price then raise exception 'Insufficient wallet balance'; end if;
  v_end:=case when p_billing_interval='year' then now()+interval '1 year' else now()+interval '1 month' end;
  v_reference:='OMNI-SUB-'||replace(gen_random_uuid()::text,'-','');
  v_balance:=public.debit_customer_wallet(v_price,'OMNI-WALLET-'||v_reference,null,'OmniBiz '||p_billing_interval||'ly subscription: '||p_plan_code);
  insert into public.subscription_invoices(business_id,subscription_id,plan_code,amount_minor,currency,status,provider,provider_reference,period_start,period_end,paid_at)
  values(p_business_id,v_subscription_id,p_plan_code,v_price,'NGN','paid','wallet',v_reference,now(),v_end,now())
  returning id into v_invoice;
  update public.business_subscriptions
     set plan_code=p_plan_code,status='active',current_period_start=now(),current_period_end=v_end,
         cancel_at_period_end=false,provider='wallet',provider_customer_id=v_user::text,
         provider_subscription_id=null,updated_at=now()
   where id=v_subscription_id;
  insert into public.ai_credit_wallets(business_id,plan_code,subscription_status,daily_allowance,current_period_end,provider,provider_customer_id,provider_subscription_id)
  values(p_business_id,p_plan_code,'active',v_daily,v_end,'wallet',v_user::text,null)
  on conflict(business_id) do update
    set plan_code=excluded.plan_code,subscription_status='active',daily_allowance=excluded.daily_allowance,
        current_period_end=excluded.current_period_end,provider='wallet',
        provider_customer_id=excluded.provider_customer_id,provider_subscription_id=null,updated_at=now();
  return query select v_invoice,v_price,v_balance,v_end;
end;
$function$;

revoke all on function public.subscribe_business_with_wallet(uuid,text,text) from public, anon;
grant execute on function public.subscribe_business_with_wallet(uuid,text,text) to authenticated;
