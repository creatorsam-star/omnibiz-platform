-- OmniBiz authenticated SECURITY DEFINER RPC guard.
-- Read-only catalog regression test; does not replace live two-user/role tests.
do $$
declare
  v_count integer;
  v_expected text[] := array[
    'accept_team_invitation(invite_token text)',
    'adjust_inventory_stock(p_product_id uuid, p_quantity_change integer, p_note text)',
    'adjust_product_stock(target_product uuid, stock_change integer)',
    'claim_daily_ai_credits(p_business_id uuid)',
    'consume_ai_credits(p_business_id uuid, p_amount integer, p_usage_type text, p_idempotency_key text)',
    'create_business(business_name text, business_currency text)',
    'create_team_invitation(target_business uuid, invite_email text, invite_role text)',
    'get_notification_preferences(target_business uuid)',
    'get_platform_admin_overview()',
    'has_business_role(target_business uuid, allowed_roles text[])',
    'is_business_member(target_business uuid)',
    'list_notification_events(target_business uuid)',
    'list_team_invitations(target_business uuid)',
    'list_team_members(target_business uuid)',
    'receive_purchase_order(p_purchase_order_id uuid)',
    'save_notification_preferences(target_business uuid, order_created boolean, payment_received boolean, order_dispatched boolean, order_delivered boolean, customer_receipt boolean, notification_email text)'
  ];
begin
  -- Anonymous clients must never execute public SECURITY DEFINER routines.
  select count(*) into v_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prosecdef
    and has_function_privilege('anon', p.oid, 'EXECUTE');
  if v_count <> 0 then
    raise exception 'FAIL: anon can execute % public SECURITY DEFINER functions', v_count;
  end if;

  -- Keep the signed-in RPC surface explicit; new functions require review.
  select count(*) into v_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prosecdef
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    and (p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')') <> all(v_expected);
  if v_count <> 0 then
    raise exception 'FAIL: % unexpected authenticated SECURITY DEFINER functions', v_count;
  end if;

  -- Every approved signed-in RPC must remain executable and reference auth.uid().
  select count(*) into v_count
  from unnest(v_expected) expected(signature)
  where not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')
      and (p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')') = expected.signature
      and position('auth.uid()' in lower(p.prosrc)) > 0
      and coalesce(array_to_string(p.proconfig, ','), '') ilike '%search_path=%'
  );
  if v_count <> 0 then
    raise exception 'FAIL: % approved RPCs are missing, lack auth.uid(), or lack a fixed search_path', v_count;
  end if;

  raise notice 'PASS: authenticated SECURITY DEFINER allowlist, auth.uid() references, fixed search_path, and anon denial.';
end $$;
