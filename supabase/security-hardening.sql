-- OmniBiz security hardening migration
-- Run AFTER supabase/schema.sql in the Supabase SQL Editor.
-- Direct client-side team membership mutations are disabled until audited
-- server-side invitation and role-management workflows are implemented.

drop policy if exists "Owners manage memberships" on public.business_members;
revoke insert, update, delete on public.business_members from authenticated;
grant select on public.business_members to authenticated;

create or replace function public.protect_owner_membership()
returns trigger language plpgsql security definer set search_path = public as $$
declare owner_user uuid;
begin
  if tg_op = 'DELETE' then
    select owner_id into owner_user from public.businesses where id = old.business_id;
  else
    select owner_id into owner_user from public.businesses where id = new.business_id;
  end if;
  if tg_op = 'DELETE' then
    if old.user_id = owner_user and old.role = 'owner' then
      raise exception 'The primary owner membership cannot be deleted';
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if old.user_id = owner_user and (new.user_id <> old.user_id or new.role <> 'owner' or new.business_id <> old.business_id) then
      raise exception 'The primary owner membership cannot be changed';
    end if;
    return new;
  elsif tg_op = 'INSERT' then
    if new.user_id = owner_user and new.role <> 'owner' then
      raise exception 'The business owner must have the owner role';
    end if;
    return new;
  end if;
  return null;
end;
$$;
drop trigger if exists business_members_protect_owner on public.business_members;
create trigger business_members_protect_owner
before insert or update or delete on public.business_members
for each row execute function public.protect_owner_membership();


-- Trigger functions are not API endpoints; prevent direct RPC execution.
revoke all on function public.protect_owner_membership() from public, anon, authenticated;
