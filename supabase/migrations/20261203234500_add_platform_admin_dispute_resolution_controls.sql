create or replace function public.get_platform_marketplace_disputes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_uid uuid := auth.uid(); v_result jsonb;
begin
  if v_uid is null or not exists(select 1 from private.platform_admins pa where pa.user_id=v_uid) then
    raise exception 'Platform administrator access required' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',d.id,'business_id',d.business_id,'business_name',b.name,
    'order_reference',o.reference,'category',d.category,'status',d.status,
    'description',d.description,'resolution',d.resolution,'created_at',d.created_at,
    'updated_at',d.updated_at
  ) order by d.created_at desc),'[]'::jsonb)
  into v_result
  from public.marketplace_disputes d
  join public.businesses b on b.id=d.business_id
  join public.orders o on o.id=d.order_id;
  return v_result;
end;
$function$;

create or replace function public.resolve_marketplace_dispute_admin(
  target_dispute uuid,
  target_action text,
  target_reason text
) returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare v_uid uuid := auth.uid(); v_business uuid; v_status text; v_new_status text; v_event text; v_resolution text;
begin
  if v_uid is null or not exists(select 1 from private.platform_admins pa where pa.user_id=v_uid) then
    raise exception 'Platform administrator access required' using errcode='42501';
  end if;
  if target_reason is null or length(trim(target_reason)) < 10 or length(target_reason) > 2000 then
    raise exception 'Provide an administrative reason of at least 10 characters';
  end if;
  case target_action
    when 'request_buyer_info' then v_new_status:='awaiting_buyer'; v_event:='admin_requested_buyer_info'; v_resolution:=null;
    when 'request_seller_info' then v_new_status:='awaiting_seller'; v_event:='admin_requested_seller_info'; v_resolution:=null;
    when 'close_no_financial_action' then v_new_status:='closed'; v_event:='admin_closed_no_financial_action'; v_resolution:='Closed without financial action: '||trim(target_reason);
    else raise exception 'Unsupported administrative action';
  end case;
  select d.business_id,d.status into v_business,v_status
  from public.marketplace_disputes d where d.id=target_dispute for update;
  if not found then raise exception 'Dispute not found'; end if;
  if v_status in ('resolved_buyer','resolved_seller','closed') then
    raise exception 'This dispute is already closed';
  end if;
  update public.marketplace_disputes
  set status=v_new_status,resolution=v_resolution,updated_at=now(),
      resolved_by=case when v_new_status='closed' then v_uid else null end,
      resolved_at=case when v_new_status='closed' then now() else null end
  where id=target_dispute;
  insert into public.marketplace_dispute_events(
    dispute_id,business_id,actor_type,actor_user_id,event_type,message,metadata
  ) values (
    target_dispute,v_business,'platform',v_uid,v_event,trim(target_reason),
    jsonb_build_object('action',target_action)
  );
  return v_new_status;
end;
$function$;

revoke all on function public.get_platform_marketplace_disputes() from public,anon;
revoke all on function public.resolve_marketplace_dispute_admin(uuid,text,text) from public,anon;
grant execute on function public.get_platform_marketplace_disputes() to authenticated;
grant execute on function public.resolve_marketplace_dispute_admin(uuid,text,text) to authenticated;
