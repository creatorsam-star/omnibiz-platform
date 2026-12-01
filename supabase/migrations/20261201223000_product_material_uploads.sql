alter table public.products add column if not exists image_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-materials', 'product-materials', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Business members upload product materials" on storage.objects;
create policy "Business members upload product materials"
on storage.objects for insert to authenticated
with check (bucket_id = 'product-materials' and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' and public.is_business_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "Business members update product materials" on storage.objects;
create policy "Business members update product materials"
on storage.objects for update to authenticated
using (bucket_id = 'product-materials' and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' and public.is_business_member(((storage.foldername(name))[1])::uuid))
with check (bucket_id = 'product-materials' and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' and public.is_business_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "Business members delete product materials" on storage.objects;
create policy "Business members delete product materials"
on storage.objects for delete to authenticated
using (bucket_id = 'product-materials' and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$' and public.is_business_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "Public can view product materials" on storage.objects;
create policy "Public can view product materials"
on storage.objects for select to public using (bucket_id = 'product-materials');
