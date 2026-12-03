create or replace function public.validate_order_dispute_token(target_order uuid,target_hash text)
returns table(order_id uuid,business_id uuid,reference text,order_status text)
language sql security definer set search_path='' as $fn$
 select o.id,o.business_id,o.reference,o.status from public.orders o join private.order_confirmation_tokens t on t.order_id=o.id
 where o.id=target_order and t.token_hash=target_hash and t.expires_at>now() limit 1
$fn$;
revoke all on function public.validate_order_dispute_token(uuid,text) from public,anon,authenticated;
grant execute on function public.validate_order_dispute_token(uuid,text) to service_role;
create or replace function public.open_marketplace_dispute_with_token(target_order uuid,target_hash text,target_category text,target_description text)
returns table(dispute_id uuid,business_id uuid,dispute_status text)
language plpgsql security definer set search_path='' as $fn$
declare v_order public.orders%rowtype; v_dispute uuid;
begin
 select o.* into v_order from public.orders o join private.order_confirmation_tokens t on t.order_id=o.id
 where o.id=target_order and t.token_hash=target_hash and t.expires_at>now() for update of o;
 if not found then raise exception 'Invalid or expired private order token'; end if;
 if v_order.status='cancelled' then raise exception 'Cancelled orders cannot be disputed'; end if;
 if target_category not in ('not_received','wrong_item','damaged_item','missing_items','seller_non_delivery','buyer_misconduct','payment_issue','other')
 or target_description is null or length(trim(target_description))<10 or length(target_description)>5000 then raise exception 'Invalid dispute details'; end if;
 insert into public.marketplace_disputes(order_id,business_id,opened_by_type,category,description,status)
 values(v_order.id,v_order.business_id,'buyer',target_category,trim(target_description),'open') returning id into v_dispute;
 insert into public.marketplace_dispute_events(dispute_id,business_id,actor_type,event_type,message,metadata)
 values(v_dispute,v_order.business_id,'buyer','opened',trim(target_description),jsonb_build_object('order_reference',v_order.reference));
 update public.marketplace_payment_allocations set settlement_state='disputed',updated_at=now()
 where order_id=v_order.id and payment_state in ('captured','authorized') and settlement_state not in ('released','refunded');
 return query select v_dispute,v_order.business_id,'open'::text;
end;
$fn$;
revoke all on function public.open_marketplace_dispute_with_token(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.open_marketplace_dispute_with_token(uuid,text,text,text) to service_role;