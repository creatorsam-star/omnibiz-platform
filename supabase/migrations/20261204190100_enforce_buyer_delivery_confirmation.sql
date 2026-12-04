CREATE OR REPLACE FUNCTION public.guard_buyer_delivery_confirmation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.customer_confirmed_at IS NOT NULL AND v_role <> 'service_role' THEN
      RAISE EXCEPTION 'Only the trusted confirmation service can record buyer receipt';
    END IF;
    IF NEW.status = 'completed'
       AND NEW.delivery_status <> 'not_required'
       AND NEW.customer_confirmed_at IS NULL THEN
      RAISE EXCEPTION 'A delivered order requires buyer confirmation before completion';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.customer_confirmed_at IS DISTINCT FROM OLD.customer_confirmed_at
     AND v_role <> 'service_role' THEN
    RAISE EXCEPTION 'Only the trusted confirmation service can record buyer receipt';
  END IF;

  IF NEW.status = 'completed'
     AND NEW.delivery_status <> 'not_required'
     AND NEW.customer_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'A delivered order requires buyer confirmation before completion';
  END IF;

  IF NEW.status = 'completed'
     AND OLD.status IS DISTINCT FROM 'completed'
     AND NEW.delivery_status <> 'not_required'
     AND v_role <> 'service_role' THEN
    RAISE EXCEPTION 'Only buyer confirmation can complete a delivery order';
  END IF;

  IF OLD.customer_confirmed_at IS NOT NULL
     AND v_role <> 'service_role'
     AND (NEW.status IS DISTINCT FROM 'completed'
          OR NEW.delivery_status IS DISTINCT FROM OLD.delivery_status) THEN
    RAISE EXCEPTION 'Buyer-confirmed delivery records are locked';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_buyer_delivery_confirmation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_guard_buyer_delivery_confirmation ON public.orders;
CREATE TRIGGER orders_guard_buyer_delivery_confirmation
BEFORE INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.guard_buyer_delivery_confirmation();
