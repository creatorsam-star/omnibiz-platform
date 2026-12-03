insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'marketplace-dispute-evidence',
  'marketplace-dispute-evidence',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','application/pdf','video/mp4']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- No anon/authenticated storage.objects policies are created for this bucket.
-- Trusted Edge Functions use the service-role key after validating the buyer token or seller membership.
