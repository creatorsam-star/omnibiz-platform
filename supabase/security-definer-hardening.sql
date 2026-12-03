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
