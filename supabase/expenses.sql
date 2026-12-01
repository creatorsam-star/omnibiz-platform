create table if not exists public.expenses (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
 description text not null check(length(trim(description)) between 2 and 180),
 category text not null default 'Other' check(length(trim(category)) between 2 and 60),
 amount numeric(14,2) not null check(amount > 0), expense_date date not null default current_date,
 payment_method text not null default 'other' check(payment_method in ('bank_transfer','card','cash','other')),
 reference text check(reference is null or length(reference) <= 120), notes text check(notes is null or length(notes) <= 1000),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists expenses_business_date_idx on public.expenses(business_id,expense_date desc);
create index if not exists expenses_business_category_idx on public.expenses(business_id,category);
alter table public.expenses enable row level security;
drop policy if exists "Workspace members read expenses" on public.expenses;
create policy "Workspace members read expenses" on public.expenses for select to authenticated using(public.has_business_role(business_id,array['owner','admin','staff','viewer']));
drop policy if exists "Operators create expenses" on public.expenses;
create policy "Operators create expenses" on public.expenses for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin','staff']) and created_by=(select auth.uid()));
drop policy if exists "Admins update expenses" on public.expenses;
create policy "Admins update expenses" on public.expenses for update to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
drop policy if exists "Admins delete expenses" on public.expenses;
create policy "Admins delete expenses" on public.expenses for delete to authenticated using(public.has_business_role(business_id,array['owner','admin']));
grant select,insert,update,delete on public.expenses to authenticated;
revoke insert,update on public.expenses from authenticated;
grant insert(business_id,description,category,amount,expense_date,payment_method,reference,notes,created_by) on public.expenses to authenticated;
grant update(description,category,amount,expense_date,payment_method,reference,notes,updated_at) on public.expenses to authenticated;