create or replace function public.validate_order_seller_review_token(target_order uuid,target_hash text)
returns boolean
language sql
security definer
set search_path=''
as $$
  select exists (
    select 1
    from public.orders o
    join private.order_confirmation_tokens t on t.order_id=o.id
    where o.id=target_order
      and o.customer_confirmed_at is not null
      and t.token_hash=target_hash
      and t.consumed_at is not null
      and t.expires_at>now()
  );
$$;

revoke all on function public.validate_order_seller_review_token(uuid,text) from public,anon,authenticated;
grant execute on function public.validate_order_seller_review_token(uuid,text) to service_role;
