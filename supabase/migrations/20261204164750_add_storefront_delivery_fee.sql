ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS storefront_delivery_fee numeric(12,2) NOT NULL DEFAULT 0
  CHECK (storefront_delivery_fee >= 0);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_fee numeric(12,2) NOT NULL DEFAULT 0
  CHECK (delivery_fee >= 0);
