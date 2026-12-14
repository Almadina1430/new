-- SANAN EDU HUB private File Library storage.
-- Run this file once in the Supabase SQL Editor for existing installations.
-- The bucket stays private. Members can read files with signed-in sessions.
-- Only active administrators can upload, replace, or delete files.

insert into storage.buckets (id, name, public, file_size_limit)
values ('sanan-files', 'sanan-files', false, 52428800)
on conflict (id) do update
set public = false,
    file_size_limit = 52428800;

drop policy if exists "Members view private library files" on storage.objects;
create policy "Members view private library files"
on storage.objects
for select to authenticated
using (
  bucket_id = 'sanan-files'
  and exists (
    select 1
    from public.sanan_profiles p
    where p.id = auth.uid()
      and p.blocked = false
  )
);

drop policy if exists "Admins upload private library files" on storage.objects;
create policy "Admins upload private library files"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'sanan-files'
  and public.sanan_is_admin()
);

drop policy if exists "Admins update private library files" on storage.objects;
create policy "Admins update private library files"
on storage.objects
for update to authenticated
using (
  bucket_id = 'sanan-files'
  and public.sanan_is_admin()
)
with check (
  bucket_id = 'sanan-files'
  and public.sanan_is_admin()
);

drop policy if exists "Admins delete private library files" on storage.objects;
create policy "Admins delete private library files"
on storage.objects
for delete to authenticated
using (
  bucket_id = 'sanan-files'
  and public.sanan_is_admin()
);
