create or replace function public.validate_order_dispute_token(target_order uuid,target_hash text)
returns table(order_id uuid,business_id uuid,reference text,order_status text)
language sql security definer set search_path='' as $fn$
 select o.id,o.business_id,o.reference,o.status from public.orders o join private.order_confirmation_tokens t on t.order_id=o.id
 where o.id=target_order and t.token_hash=target_hash and t.expires_at>now() limit 1
$fn$;
revoke all on function public.validate_order_dispute_token(uuid,text) from public,anon,authenticated;
grant execute on function public.validate_order_dispute_token(uuid,text) to service_role;