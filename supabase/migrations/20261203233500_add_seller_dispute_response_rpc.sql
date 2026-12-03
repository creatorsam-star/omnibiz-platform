create or replace function public.add_marketplace_dispute_seller_response(
  target_dispute uuid,
  target_message text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_business uuid;
  v_status text;
  v_event uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if target_message is null or length(trim(target_message)) < 3 or length(target_message) > 5000 then
    raise exception 'Response must be between 3 and 5000 characters';
  end if;

  select d.business_id, d.status
    into v_business, v_status
  from public.marketplace_disputes d
  where d.id = target_dispute
  for update;

  if not found then raise exception 'Dispute not found'; end if;
  if not public.has_business_role(v_business, array['owner','admin','staff']) then
    raise exception 'You are not allowed to respond to this dispute';
  end if;
  if v_status not in ('open','under_review','awaiting_seller') then
    raise exception 'This dispute is not accepting seller responses';
  end if;

  insert into public.marketplace_dispute_events(
    dispute_id,business_id,actor_type,actor_user_id,event_type,message,metadata
  ) values (
    target_dispute,v_business,'seller',v_user,'seller_response',trim(target_message),'{}'::jsonb
  ) returning id into v_event;

  update public.marketplace_disputes
  set status='under_review',updated_at=now()
  where id=target_dispute;

  return v_event;
end;
$function$;

revoke all on function public.add_marketplace_dispute_seller_response(uuid,text) from public, anon;
grant execute on function public.add_marketplace_dispute_seller_response(uuid,text) to authenticated;
