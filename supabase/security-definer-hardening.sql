-- Security hardening applied 2026-12-03.
-- These functions fully qualify application relations and pin search_path to empty.

create or replace function public.create_business(business_name text,business_currency text default 'NGN')
returns uuid language plpgsql security definer set search_path='' as $func$
declare new_business_id uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if pg_catalog.length(pg_catalog.btrim(business_name)) not between 1 and 120 then raise exception 'Business name must be 1–120 characters'; end if;
 if business_currency !~ '^[A-Z]{3}$' then raise exception 'Currency must be a 3-letter uppercase code'; end if;
 insert into public.businesses(name,owner_id,currency) values(pg_catalog.btrim(business_name),auth.uid(),business_currency) returning id into new_business_id;
 insert into public.business_members(business_id,user_id,role) values(new_business_id,auth.uid(),'owner');
 return new_business_id;
end;
$func$;
revoke all on function public.create_business(text,text) from public,anon;
grant execute on function public.create_business(text,text) to authenticated;

create or replace function public.accept_team_invitation(invite_token text)
returns uuid language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); actor_email text; invite public.team_invitations%rowtype;
begin
 if actor is null then raise exception 'Sign in before accepting an invitation'; end if;
 actor_email:=pg_catalog.lower(coalesce(auth.jwt()->>'email',''));
 if pg_catalog.length(invite_token)<>64 or invite_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid invitation link'; end if;
 select * into invite from public.team_invitations where token_hash=pg_catalog.encode(extensions.digest(invite_token,'sha256'),'hex') for update;
 if not found then raise exception 'Invitation not found or already revoked'; end if;
 if invite.accepted_at is not null then raise exception 'Invitation has already been accepted'; end if;
 if invite.expires_at<=pg_catalog.now() then raise exception 'Invitation has expired'; end if;
 if actor_email='' or actor_email<>pg_catalog.lower(invite.email) then raise exception 'Sign in using the email address this invitation was sent to'; end if;
 insert into public.business_members(business_id,user_id,role) values(invite.business_id,actor,invite.role) on conflict(business_id,user_id) do nothing;
 update public.team_invitations set accepted_at=pg_catalog.now() where id=invite.id;
 return invite.business_id;
end;
$func$;
revoke all on function public.accept_team_invitation(text) from public,anon;
grant execute on function public.accept_team_invitation(text) to authenticated;

create or replace function public.create_team_invitation(target_business uuid,invite_email text,invite_role text)
returns table(invitation_id uuid,invite_token text,expires_at timestamptz)
language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); raw_token text; new_id uuid; expiry timestamptz;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Only owners and admins can invite team members'; end if;
 if invite_role not in ('admin','staff','viewer') then raise exception 'Invalid team role'; end if;
 if invite_role='admin' and not public.has_business_role(target_business,array['owner']) then raise exception 'Only the business owner can invite an admin'; end if;
 if pg_catalog.length(pg_catalog.btrim(invite_email))<5 or pg_catalog.length(pg_catalog.btrim(invite_email))>254 or pg_catalog.btrim(invite_email) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'Enter a valid email address'; end if;
 if exists(select 1 from public.business_members m join auth.users u on u.id=m.user_id where m.business_id=target_business and pg_catalog.lower(u.email)=pg_catalog.lower(pg_catalog.btrim(invite_email))) then raise exception 'This person is already a team member'; end if;
 delete from public.team_invitations where business_id=target_business and pg_catalog.lower(email)=pg_catalog.lower(pg_catalog.btrim(invite_email)) and accepted_at is null;
 raw_token:=pg_catalog.encode(extensions.gen_random_bytes(32),'hex'); expiry:=pg_catalog.now()+interval '7 days';
 insert into public.team_invitations(business_id,email,role,token_hash,invited_by,expires_at) values(target_business,pg_catalog.lower(pg_catalog.btrim(invite_email)),invite_role,pg_catalog.encode(extensions.digest(raw_token,'sha256'),'hex'),actor,expiry) returning id into new_id;
 return query select new_id,raw_token,expiry;
end;
$func$;
revoke all on function public.create_team_invitation(uuid,text,text) from public,anon;
grant execute on function public.create_team_invitation(uuid,text,text) to authenticated;

alter function public.get_notification_preferences(uuid) set search_path='';
alter function public.list_team_invitations(uuid) set search_path='';
alter function public.list_team_members(uuid) set search_path='';
alter function public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,boolean,text) set search_path='';
alter function public.has_business_role(uuid,text[]) set search_path='';
alter function public.is_business_member(uuid) set search_path='';
alter function public.award_customer_loyalty_points() set search_path='';
alter function public.consume_edge_rate_limit(text,text,integer,integer) set search_path='';
alter function public.create_free_business_subscription() set search_path='';
alter function public.deduct_order_stock_on_completion() set search_path='';
alter function public.expire_storefront_stock_reservations() set search_path='';
alter function public.handle_new_user() set search_path='';
alter function public.list_notification_events(uuid) set search_path='';
alter function public.protect_owner_membership() set search_path='';
alter function public.release_cancelled_order_stock() set search_path='';
alter function public.release_order_stock_reservations(uuid) set search_path='';
alter function public.reserve_storefront_order_stock(uuid) set search_path='';


-- Latest plan-aware team and notification function definitions. Keep these after legacy definitions above.
create or replace function public.create_team_invitation(target_business uuid,invite_email text,invite_role text)
returns table(invitation_id uuid,invite_token text,expires_at timestamptz) language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); raw_token text; new_id uuid; expiry timestamptz; max_members integer; current_members integer; pending_invites integer;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Only owners and admins can invite team members'; end if;
 perform private.refresh_business_subscription_entitlements(target_business);
 if invite_role not in ('admin','staff','viewer') then raise exception 'Invalid team role'; end if;
 if invite_role='admin' and not public.has_business_role(target_business,array['owner']) then raise exception 'Only the business owner can invite an admin'; end if;
 if length(btrim(invite_email))<5 or length(btrim(invite_email))>254 or btrim(invite_email) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' then raise exception 'Enter a valid email address'; end if;
 if exists(select 1 from public.business_members m join auth.users u on u.id=m.user_id where m.business_id=target_business and lower(u.email)=lower(btrim(invite_email))) then raise exception 'This person is already a team member'; end if;
 select sp.max_team_members into max_members from public.business_subscriptions bs join public.subscription_plans sp on sp.code=bs.plan_code where bs.business_id=target_business;
 if max_members is not null then
  select count(*) into current_members from public.business_members m where m.business_id=target_business;
  select count(*) into pending_invites from public.team_invitations ti where ti.business_id=target_business and ti.accepted_at is null and ti.expires_at>now();
  if current_members+pending_invites>=max_members then raise exception 'Your current plan allows up to % team members. Upgrade your plan to invite more.',max_members; end if;
 end if;
 delete from public.team_invitations ti where ti.business_id=target_business and lower(ti.email)=lower(btrim(invite_email)) and ti.accepted_at is null;
 raw_token:=encode(extensions.gen_random_bytes(32),'hex'); expiry:=now()+interval '7 days';
 insert into public.team_invitations(business_id,email,role,token_hash,invited_by,expires_at) values(target_business,lower(btrim(invite_email)),invite_role,encode(extensions.digest(raw_token,'sha256'),'hex'),actor,expiry) returning id into new_id;
 return query select new_id,raw_token,expiry;
end;
$func$;
revoke all on function public.create_team_invitation(uuid,text,text) from public,anon;
grant execute on function public.create_team_invitation(uuid,text,text) to authenticated;

create or replace function public.accept_team_invitation(invite_token text)
returns uuid language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); actor_email text; invite public.team_invitations%rowtype; max_members integer; current_members integer;
begin
 if actor is null then raise exception 'Sign in before accepting an invitation'; end if;
 actor_email:=lower(coalesce(auth.jwt()->>'email',''));
 if length(invite_token)<>64 or invite_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid invitation link'; end if;
 select * into invite from public.team_invitations where token_hash=encode(extensions.digest(invite_token,'sha256'),'hex') for update;
 if not found then raise exception 'Invitation not found or already revoked'; end if;
 if invite.accepted_at is not null then raise exception 'Invitation has already been accepted'; end if;
 if invite.expires_at<=now() then raise exception 'Invitation has expired'; end if;
 if actor_email='' or actor_email<>lower(invite.email) then raise exception 'Sign in using the email address this invitation was sent to'; end if;
 perform private.refresh_business_subscription_entitlements(invite.business_id);
 select sp.max_team_members into max_members from public.business_subscriptions bs join public.subscription_plans sp on sp.code=bs.plan_code where bs.business_id=invite.business_id;
 select count(*) into current_members from public.business_members m where m.business_id=invite.business_id;
 if max_members is not null and current_members>=max_members then raise exception 'This workspace has reached its team-member limit. Ask the owner to upgrade the plan.'; end if;
 insert into public.business_members(business_id,user_id,role) values(invite.business_id,actor,invite.role) on conflict(business_id,user_id) do nothing;
 update public.team_invitations set accepted_at=now() where id=invite.id;
 return invite.business_id;
end;
$func$;
revoke all on function public.accept_team_invitation(text) from public,anon;
grant execute on function public.accept_team_invitation(text) to authenticated;

create or replace function public.save_notification_preferences(target_business uuid,order_created boolean,payment_received boolean,order_dispatched boolean,order_delivered boolean,customer_receipt boolean,notification_email text)
returns void language plpgsql security definer set search_path='' as $func$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 if notification_email is not null and (length(notification_email)>254 or notification_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$') then raise exception 'Enter a valid notification email'; end if;
 insert into public.notification_preferences(business_id,email_order_created,email_payment_received,email_order_dispatched,email_order_delivered,email_customer_receipt,owner_email)
 values(target_business,order_created,payment_received,order_dispatched,order_delivered,customer_receipt,nullif(btrim(notification_email),''))
 on conflict(business_id) do update set email_order_created=excluded.email_order_created,email_payment_received=excluded.email_payment_received,email_order_dispatched=excluded.email_order_dispatched,email_order_delivered=excluded.email_order_delivered,email_customer_receipt=excluded.email_customer_receipt,owner_email=excluded.owner_email,updated_at=now();
end;
$func$;
revoke all on function public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,boolean,text) from public,anon;
grant execute on function public.save_notification_preferences(uuid,boolean,boolean,boolean,boolean,boolean,text) to authenticated;


-- Invite acceptance refreshes expiry without requiring the not-yet-joined user to already be a member.
create or replace function public.accept_team_invitation(invite_token text)
returns uuid language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); actor_email text; invite public.team_invitations%rowtype; max_members integer; current_members integer; v_plan text; v_status text; v_end timestamptz; free_daily integer;
begin
 if actor is null then raise exception 'Sign in before accepting an invitation'; end if;
 actor_email:=lower(coalesce(auth.jwt()->>'email',''));
 if length(invite_token)<>64 or invite_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid invitation link'; end if;
 select * into invite from public.team_invitations where token_hash=encode(extensions.digest(invite_token,'sha256'),'hex') for update;
 if not found then raise exception 'Invitation not found or already revoked'; end if;
 if invite.accepted_at is not null then raise exception 'Invitation has already been accepted'; end if;
 if invite.expires_at<=now() then raise exception 'Invitation has expired'; end if;
 if actor_email='' or actor_email<>lower(invite.email) then raise exception 'Sign in using the email address this invitation was sent to'; end if;
 select plan_code,status,current_period_end into v_plan,v_status,v_end from public.business_subscriptions where business_id=invite.business_id for update;
 if v_plan is null then raise exception 'Workspace subscription is missing'; end if;
 if v_plan<>'free' and (v_status<>'active' or v_end is null or v_end<=now()) then
  update public.business_subscriptions set plan_code='free',status='active',current_period_start=now(),current_period_end=null,cancel_at_period_end=false,provider=null,provider_customer_id=null,provider_subscription_id=null,updated_at=now() where business_id=invite.business_id;
  select daily_ai_credits into free_daily from public.subscription_plans where code='free';
  update public.ai_credit_wallets set plan_code='free',subscription_status='active',daily_allowance=coalesce(free_daily,5),current_period_end=null,provider=null,provider_customer_id=null,provider_subscription_id=null,updated_at=now() where business_id=invite.business_id;
  v_plan:='free';
 end if;
 select sp.max_team_members into max_members from public.subscription_plans sp where sp.code=v_plan;
 select count(*) into current_members from public.business_members m where m.business_id=invite.business_id;
 if max_members is not null and current_members>=max_members then raise exception 'This workspace has reached its team-member limit. Ask the owner to upgrade the plan.'; end if;
 insert into public.business_members(business_id,user_id,role) values(invite.business_id,actor,invite.role) on conflict(business_id,user_id) do nothing;
 update public.team_invitations set accepted_at=now() where id=invite.id;
 perform private.refresh_business_subscription_entitlements(invite.business_id);
 return invite.business_id;
end;
$func$;
revoke all on function public.accept_team_invitation(text) from public,anon;
grant execute on function public.accept_team_invitation(text) to authenticated;


-- Final invitation acceptance requires a verified Auth email before matching the invite.
create or replace function public.accept_team_invitation(invite_token text)
returns uuid language plpgsql security definer set search_path='' as $func$
declare actor uuid:=auth.uid(); actor_email text; invite public.team_invitations%rowtype; max_members integer; current_members integer; v_plan text; v_status text; v_end timestamptz; free_daily integer;
begin
 if actor is null then raise exception 'Sign in before accepting an invitation'; end if;
 select lower(u.email) into actor_email from auth.users u where u.id=actor and u.email_confirmed_at is not null;
 if actor_email is null or actor_email='' then raise exception 'Verify your email address before accepting an invitation'; end if;
 if length(invite_token)<>64 or invite_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid invitation link'; end if;
 select * into invite from public.team_invitations where token_hash=encode(extensions.digest(invite_token,'sha256'),'hex') for update;
 if not found then raise exception 'Invitation not found or already revoked'; end if;
 if invite.accepted_at is not null then raise exception 'Invitation has already been accepted'; end if;
 if invite.expires_at<=now() then raise exception 'Invitation has expired'; end if;
 if actor_email<>lower(invite.email) then raise exception 'Sign in using the email address this invitation was sent to'; end if;
 select plan_code,status,current_period_end into v_plan,v_status,v_end from public.business_subscriptions where business_id=invite.business_id for update;
 if v_plan is null then raise exception 'Workspace subscription is missing'; end if;
 if v_plan<>'free' and (v_status<>'active' or v_end is null or v_end<=now()) then
  update public.business_subscriptions set plan_code='free',status='active',current_period_start=now(),current_period_end=null,cancel_at_period_end=false,provider=null,provider_customer_id=null,provider_subscription_id=null,updated_at=now() where business_id=invite.business_id;
  select daily_ai_credits into free_daily from public.subscription_plans where code='free';
  update public.ai_credit_wallets set plan_code='free',subscription_status='active',daily_allowance=coalesce(free_daily,5),current_period_end=null,provider=null,provider_customer_id=null,provider_subscription_id=null,updated_at=now() where business_id=invite.business_id;
  v_plan:='free';
 end if;
 select sp.max_team_members into max_members from public.subscription_plans sp where sp.code=v_plan;
 select count(*) into current_members from public.business_members m where m.business_id=invite.business_id;
 if max_members is not null and current_members>=max_members then raise exception 'This workspace has reached its team-member limit. Ask the owner to upgrade the plan.'; end if;
 insert into public.business_members(business_id,user_id,role) values(invite.business_id,actor,invite.role) on conflict(business_id,user_id) do nothing;
 update public.team_invitations set accepted_at=now() where id=invite.id;
 perform private.refresh_business_subscription_entitlements(invite.business_id);
 return invite.business_id;
end;
$func$;
revoke all on function public.accept_team_invitation(text) from public,anon;
grant execute on function public.accept_team_invitation(text) to authenticated;
