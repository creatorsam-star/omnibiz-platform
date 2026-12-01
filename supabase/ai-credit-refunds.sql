-- Refund a reserved credit exactly once if the AI provider fails.
create or replace function public.refund_ai_credit_reservation(p_business_id uuid,p_idempotency_key text,p_reason text default 'provider_error')
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_charge public.ai_credit_ledger%rowtype;
 v_wallet public.ai_credit_wallets%rowtype;
 v_refund_key text;
begin
 if p_business_id is null or p_idempotency_key is null then raise exception 'Invalid refund request' using errcode='22023'; end if;
 select * into v_charge from public.ai_credit_ledger where business_id=p_business_id and idempotency_key=p_idempotency_key and entry_type='usage' for update;
 if not found then return jsonb_build_object('refunded',false,'reason','reservation_not_found'); end if;
 v_refund_key:='refund:'||p_idempotency_key;
 if exists(select 1 from public.ai_credit_ledger where business_id=p_business_id and idempotency_key=v_refund_key) then
  select * into v_wallet from public.ai_credit_wallets where business_id=p_business_id;
  return jsonb_build_object('refunded',false,'already_refunded',true,'balance',v_wallet.balance);
 end if;
 update public.ai_credit_wallets set balance=balance+abs(v_charge.amount),updated_at=now() where business_id=p_business_id returning * into v_wallet;
 insert into public.ai_credit_ledger(business_id,amount,entry_type,idempotency_key,usage_type,metadata)
 values(p_business_id,abs(v_charge.amount),'refund',v_refund_key,v_charge.usage_type,jsonb_build_object('reason',left(coalesce(p_reason,'provider_error'),100),'original_key',p_idempotency_key));
 return jsonb_build_object('refunded',true,'balance',v_wallet.balance);
end; $$;
revoke all on function public.refund_ai_credit_reservation(uuid,text,text) from public,anon,authenticated;
grant execute on function public.refund_ai_credit_reservation(uuid,text,text) to service_role;
