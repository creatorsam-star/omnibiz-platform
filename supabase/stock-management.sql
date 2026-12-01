-- Run after supabase/schema.sql in the Supabase SQL Editor.
create or replace function public.adjust_product_stock(target_product uuid, stock_change integer)
returns integer language plpgsql security definer set search_path = public as $$
declare new_stock integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if stock_change = 0 or abs(stock_change) > 1000000 then raise exception 'Invalid stock adjustment'; end if;
 update public.products p set stock=p.stock+stock_change,updated_at=now()
 where p.id=target_product
 and public.has_business_role(p.business_id,array['owner','admin','staff'])
 and p.stock+stock_change>=0
 returning p.stock into new_stock;
 if new_stock is null then raise exception 'Product not found, access denied, or stock cannot become negative'; end if;
 return new_stock;
end; $$;
revoke all on function public.adjust_product_stock(uuid,integer) from public;
grant execute on function public.adjust_product_stock(uuid,integer) to authenticated;
