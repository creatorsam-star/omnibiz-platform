alter table public.products
  add column if not exists image_urls text[] not null default '{}',
  add column if not exists colors text[] not null default '{}';

alter table public.order_items
  add column if not exists selected_color text;

create table if not exists public.seller_reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  order_id uuid not null unique references public.orders(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  rating integer not null check (rating between 1 and 5),
  review_text text check (review_text is null or char_length(review_text) <= 1000),
  created_at timestamptz not null default now()
);

alter table public.seller_reviews enable row level security;
revoke all on public.seller_reviews from anon, authenticated;
create index if not exists seller_reviews_business_created_idx
  on public.seller_reviews(business_id, created_at desc);
