CREATE OR REPLACE FUNCTION public.confirm_order_delivery_by_customer(
  target_order uuid,
  target_customer uuid
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.orders%rowtype;
  v_confirmed_at timestamptz := now();
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = target_order
    AND customer_id = target_customer
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for this customer';
  END IF;

  IF v_order.customer_confirmed_at IS NOT NULL THEN
    RETURN v_order.customer_confirmed_at;
  END IF;

  IF v_order.delivery_status <> 'delivered' THEN
    RAISE EXCEPTION 'Seller has not marked this order delivered';
  END IF;

  UPDATE public.orders
  SET customer_confirmed_at = v_confirmed_at,
      status = 'completed'
  WHERE id = target_order;

  UPDATE private.order_confirmation_tokens
  SET consumed_at = v_confirmed_at
  WHERE order_id = target_order
    AND consumed_at IS NULL;

  INSERT INTO public.order_activity(
    business_id, order_id, event_type, description, metadata
  ) VALUES (
    v_order.business_id, target_order, 'other',
    'Buyer confirmed receipt from their authenticated OmniBiz account',
    jsonb_build_object('confirmed_at', v_confirmed_at, 'source', 'authenticated_customer_portal')
  );

  RETURN v_confirmed_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_order_delivery_by_customer(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_order_delivery_by_customer(uuid, uuid) TO service_role;
