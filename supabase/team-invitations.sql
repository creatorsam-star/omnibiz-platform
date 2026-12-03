create table if not exists public.team_invitations (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 email text not null,
 role text not null check(role in ('admin','staff','viewer')),
 token_hash text not null unique,
 invited_by uuid not null references auth.users(id) on delete cascade,
 expires_at timestamptz not null default(now()+interval '7 days'),
 accepted_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists team_invitations_business_idx on public.team_invitations(business_id,created_at desc);
alter table public.team_invitations enable row level security;
revoke all on public.team_invitations from anon,authenticated;
grant all on public.team_invitations to service_role;
create policy "Service role manages team invitations" on public.team_invitations for all to service_role using (true) with check (true);

create or replace function public.create_team_invitation(target_business uuid, invite_email text, invite_role text)
returns table(invitation_id uuid, invite_token text, expires_at timestamptz)
language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); raw_token text; new_id uuid; expiry timestamptz;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Only owners and admins can invite team members'; end if;
 if invite_role not in ('admin','staff','viewer') then raise exception 'Invalid team role'; end if;
 if invite_role='admin' and not public.has_business_role(target_business,array['owner']) then raise exception 'Only the business owner can invite an admin'; end if;
 if length(trim(invite_email))<5 or length(trim(invite_email))>254 or trim(invite_email) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'Enter a valid email address'; end if;
 if exists(select 1 from public.business_members m join auth.users u on u.id=m.user_id where m.business_id=target_business and lower(u.email)=lower(trim(invite_email))) then raise exception 'This person is already a team member'; end if;
 delete from public.team_invitations where business_id=target_business and lower(email)=lower(trim(invite_email)) and accepted_at is null;
 raw_token:=encode(gen_random_bytes(32),'hex'); expiry:=now()+interval '7 days';
 insert into public.team_invitations(business_id,email,role,token_hash,invited_by,expires_at)
 values(target_business,lower(trim(invite_email)),invite_role,encode(digest(raw_token,'sha256'),'hex'),actor,expiry)
 returning id into new_id;
 return query select new_id,raw_token,expiry;
end; $$;

create or replace function public.accept_team_invitation(invite_token text)
returns uuid language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); actor_email text; invite public.team_invitations%rowtype;
begin
 if actor is null then raise exception 'Sign in before accepting an invitation'; end if;
 actor_email:=lower(coalesce(auth.jwt()->>'email',''));
 if length(invite_token)<>64 or invite_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid invitation link'; end if;
 select * into invite from public.team_invitations
 where token_hash=encode(digest(invite_token,'sha256'),'hex') for update;
 if not found then raise exception 'Invitation not found or already revoked'; end if;
 if invite.accepted_at is not null then raise exception 'Invitation has already been accepted'; end if;
 if invite.expires_at<=now() then raise exception 'Invitation has expired'; end if;
 if actor_email='' or actor_email<>lower(invite.email) then raise exception 'Sign in using the email address this invitation was sent to'; end if;
 insert into public.business_members(business_id,user_id,role) values(invite.business_id,actor,invite.role) on conflict(business_id,user_id) do nothing;
 update public.team_invitations set accepted_at=now() where id=invite.id;
 return invite.business_id;
end; $$;

create or replace function public.list_team_members(target_business uuid)
returns table(member_id uuid,full_name text,member_role text,joined_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 return query select m.user_id,coalesce(p.full_name,''),m.role,m.created_at
 from public.business_members m left join public.profiles p on p.id=m.user_id
 where m.business_id=target_business order by case m.role when 'owner' then 1 when 'admin' then 2 when 'staff' then 3 else 4 end,m.created_at;
end; $$;

create or replace function public.list_team_invitations(target_business uuid)
returns table(invitation_id uuid,email text,invite_role text,expires_at timestamptz,created_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not public.has_business_role(target_business,array['owner','admin']) then raise exception 'Owner or admin access required'; end if;
 return query select i.id,i.email,i.role,i.expires_at,i.created_at from public.team_invitations i
 where i.business_id=target_business and i.accepted_at is null and i.expires_at>now() order by i.created_at desc;
end; $$;

revoke all on function public.create_team_invitation(uuid,text,text) from public,anon,authenticated;
revoke all on function public.accept_team_invitation(text) from public,anon,authenticated;
revoke all on function public.list_team_members(uuid) from public,anon,authenticated;
revoke all on function public.list_team_invitations(uuid) from public,anon,authenticated;
grant execute on function public.create_team_invitation(uuid,text,text) to authenticated;
grant execute on function public.accept_team_invitation(text) to authenticated;
grant execute on function public.list_team_members(uuid) to authenticated;
grant execute on function public.list_team_invitations(uuid) to authenticated;

-- Team invitation creation and acceptance enforce the current subscription member limit.
-- Updated function definitions are maintained in the live database and in the subscription entitlement migration.


-- Enforce the current subscription max_team_members when creating invitations.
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

-- Invitation acceptance also rechecks the member limit after any intervening plan expiry.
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
