create table if not exists public.marketing_campaigns (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 2 and 120),
 channel text not null default 'whatsapp' check(channel in ('whatsapp','instagram','facebook','tiktok','email','other')),
 campaign_type text not null default 'promotion' check(campaign_type in ('promotion','announcement','product_launch','engagement','other')),
 message text not null check(char_length(btrim(message)) between 1 and 5000),
 status text not null default 'draft' check(status in ('draft','scheduled','published','archived')),
 scheduled_at timestamptz, created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint marketing_scheduled_time_required check(status <> 'scheduled' or scheduled_at is not null)
);
create index if not exists marketing_campaigns_business_created_idx on public.marketing_campaigns(business_id,created_at desc);
create index if not exists marketing_campaigns_business_status_idx on public.marketing_campaigns(business_id,status);
alter table public.marketing_campaigns enable row level security;
drop policy if exists "Workspace members can view marketing campaigns" on public.marketing_campaigns;
create policy "Workspace members can view marketing campaigns" on public.marketing_campaigns for select to authenticated using(exists(select 1 from public.business_members bm where bm.business_id=marketing_campaigns.business_id and bm.user_id=(select auth.uid())));
drop policy if exists "Business editors can create marketing campaigns" on public.marketing_campaigns;
create policy "Business editors can create marketing campaigns" on public.marketing_campaigns for insert to authenticated with check(created_by=(select auth.uid()) and exists(select 1 from public.business_members bm where bm.business_id=marketing_campaigns.business_id and bm.user_id=(select auth.uid()) and bm.role in ('owner','admin','staff')));
drop policy if exists "Business editors can update marketing campaigns" on public.marketing_campaigns;
create policy "Business editors can update marketing campaigns" on public.marketing_campaigns for update to authenticated using(exists(select 1 from public.business_members bm where bm.business_id=marketing_campaigns.business_id and bm.user_id=(select auth.uid()) and bm.role in ('owner','admin','staff'))) with check(exists(select 1 from public.business_members bm where bm.business_id=marketing_campaigns.business_id and bm.user_id=(select auth.uid()) and bm.role in ('owner','admin','staff')));
drop policy if exists "Business editors can delete marketing campaigns" on public.marketing_campaigns;
create policy "Business editors can delete marketing campaigns" on public.marketing_campaigns for delete to authenticated using(exists(select 1 from public.business_members bm where bm.business_id=marketing_campaigns.business_id and bm.user_id=(select auth.uid()) and bm.role in ('owner','admin','staff')));
revoke all on public.marketing_campaigns from anon,authenticated;
grant select,insert,update,delete on public.marketing_campaigns to authenticated;
grant all on public.marketing_campaigns to service_role;