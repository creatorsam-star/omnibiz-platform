-- Public storefront foundation. Applied to the connected OmniBiz Supabase project.
alter table public.businesses
  add column if not exists storefront_slug text,
  add column if not exists storefront_enabled boolean not null default false;

alter table public.products
  add column if not exists is_published boolean not null default false;

create unique index if not exists businesses_storefront_slug_unique
  on public.businesses (lower(storefront_slug))
  where storefront_slug is not null;

alter table public.businesses
  add constraint businesses_storefront_slug_format
  check (storefront_slug is null or storefront_slug ~ '^[a-z0-9][a-z0-9-]{2,39}$');

comment on column public.businesses.storefront_slug is 'Public storefront URL identifier; unique case-insensitively.';
comment on column public.businesses.storefront_enabled is 'Whether the public storefront is visible.';
comment on column public.products.is_published is 'Whether this product is visible in the public storefront.';
