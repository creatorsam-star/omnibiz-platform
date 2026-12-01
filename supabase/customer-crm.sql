-- Customer CRM fields; existing customer RLS policies remain in force.
alter table public.customers
 add column if not exists tags text[] not null default '{}',
 add column if not exists follow_up_at timestamptz,
 add column if not exists follow_up_note text,
 add column if not exists last_contacted_at timestamptz;
create index if not exists customers_business_follow_up_idx
 on public.customers (business_id, follow_up_at)
 where follow_up_at is not null;
create index if not exists customers_business_tags_gin_idx
 on public.customers using gin (tags);
