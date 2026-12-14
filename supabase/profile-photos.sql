-- Optional member profile photos for SANAN EDU HUB.
-- Safe to run once in the Supabase SQL Editor.

alter table public.sanan_profiles
  add column if not exists avatar_url text;

-- Members can update only this column on their own profile.
drop policy if exists "Members update own profile photo" on public.sanan_profiles;
create policy "Members update own profile photo"
on public.sanan_profiles
for update to authenticated
using (id = auth.uid() and blocked = false)
with check (id = auth.uid() and blocked = false);

grant update (avatar_url) on public.sanan_profiles to authenticated;

-- Public read lets profile photos appear beside member names.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = true,
    file_size_limit = 3145728,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Anyone can view member profile photos" on storage.objects;
create policy "Anyone can view member profile photos"
on storage.objects
for select to public
using (bucket_id = 'profile-avatars');

drop policy if exists "Members upload own profile photo" on storage.objects;
create policy "Members upload own profile photo"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'profile-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);

drop policy if exists "Members update own profile photo file" on storage.objects;
create policy "Members update own profile photo file"
on storage.objects
for update to authenticated
using (
  bucket_id = 'profile-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
)
with check (
  bucket_id = 'profile-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);

drop policy if exists "Members delete own profile photo" on storage.objects;
create policy "Members delete own profile photo"
on storage.objects
for delete to authenticated
using (
  bucket_id = 'profile-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);
