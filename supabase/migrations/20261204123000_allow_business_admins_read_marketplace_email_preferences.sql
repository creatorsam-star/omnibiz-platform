grant select on table public.notification_preferences to authenticated;

drop policy if exists "Business owners and admins read notification preferences" on public.notification_preferences;
create policy "Business owners and admins read notification preferences"
on public.notification_preferences
for select
to authenticated
using (public.has_business_role(business_id, array['owner','admin']));
