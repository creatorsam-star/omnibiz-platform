create or replace function public.save_marketplace_dispute_notification_settings(
  target_business uuid,
  enabled boolean,
  target_email text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := nullif(trim(target_email), '');
  v_domain text;
begin
  if auth.uid() is null or not public.has_business_role(target_business, array['owner','admin']) then
    raise exception 'Owner or admin access required';
  end if;

  if v_email is not null then
    if length(v_email) > 254
       or length(v_email) - length(replace(v_email, '@', '')) <> 1
       or position('@' in v_email) < 2 then
      raise exception 'Enter a valid notification email address';
    end if;
    v_domain := split_part(v_email, '@', 2);
    if position('.' in v_domain) < 2
       or v_domain like '.%'
       or v_domain like '%.'
       or v_domain like '%..%' then
      raise exception 'Enter a valid notification email address';
    end if;
  end if;

  if enabled and v_email is null then
    raise exception 'Enter a seller notification email before enabling alerts';
  end if;

  insert into public.notification_preferences(business_id, email_marketplace_disputes, owner_email)
  values (target_business, enabled, v_email)
  on conflict (business_id) do update
    set email_marketplace_disputes = excluded.email_marketplace_disputes,
        owner_email = excluded.owner_email,
        updated_at = now();

  return true;
end;
$function$;

revoke all on function public.save_marketplace_dispute_notification_settings(uuid, boolean, text) from public, anon;
grant execute on function public.save_marketplace_dispute_notification_settings(uuid, boolean, text) to authenticated;
