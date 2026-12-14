-- SANAN EDU HUB database setup
-- Run this entire file once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.sanan_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role text not null default 'member' check (role in ('member','admin')),
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.sanan_lectures (
  id text primary key,
  title text not null default 'Untitled',
  data jsonb not null default '{}'::jsonb,
  video_path text,
  sort_order bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Preserve the object path from older public video URLs before the bucket is made private.
update public.sanan_lectures
set video_path = regexp_replace(data->>'videoUrl', '^.*/sanan-media/([^?]+).*$','\1')
where video_path is null
  and data ? 'videoUrl'
  and data->>'videoUrl' like '%/storage/v1/object/%/sanan-media/%';

create table if not exists public.sanan_user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stats jsonb,
  progress jsonb,
  updated_at timestamptz not null default now()
);

create or replace function public.sanan_is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sanan_profiles
    where id = auth.uid() and role = 'admin' and blocked = false
  );
$$;

create or replace function public.sanan_handle_new_user()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.sanan_profiles(id,email,full_name,role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)),
    case when lower(coalesce(new.email,'')) = 'hasnankhan5032@gmail.com' then 'admin' else 'member' end
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists sanan_auth_user_created on auth.users;
create trigger sanan_auth_user_created
after insert on auth.users
for each row execute procedure public.sanan_handle_new_user();

-- Create profiles for accounts that existed before this setup was run.
insert into public.sanan_profiles(id,email,full_name,role)
select
  u.id,
  u.email,
  coalesce(u.raw_user_meta_data->>'full_name', split_part(coalesce(u.email,''),'@',1)),
  case when lower(coalesce(u.email,'')) = 'hasnankhan5032@gmail.com' then 'admin' else 'member' end
from auth.users u
on conflict (id) do update
set email = excluded.email,
    full_name = coalesce(public.sanan_profiles.full_name, excluded.full_name),
    role = case when lower(coalesce(excluded.email,'')) = 'hasnankhan5032@gmail.com'
                then 'admin' else public.sanan_profiles.role end;

-- Remove any legacy signed/public video URL from the publicly readable JSON catalogue.
update public.sanan_lectures
set data = data - 'videoUrl'
where video_path is not null and data ? 'videoUrl';

create or replace function public.sanan_admin_set_role(target uuid, new_role text)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if not public.sanan_is_admin() then raise exception 'Administrator access required'; end if;
  if new_role not in ('member','admin') then raise exception 'Invalid role'; end if;
  if target = auth.uid() and new_role <> 'admin' then raise exception 'You cannot remove your own admin role'; end if;
  update public.sanan_profiles set role = new_role where id = target;
end;
$$;

create or replace function public.sanan_admin_set_blocked(target uuid, is_blocked boolean)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if not public.sanan_is_admin() then raise exception 'Administrator access required'; end if;
  if target = auth.uid() then raise exception 'You cannot block your own account'; end if;
  update public.sanan_profiles set blocked = is_blocked,
    role = case when is_blocked then 'member' else role end
  where id = target;
end;
$$;

alter table public.sanan_profiles enable row level security;
alter table public.sanan_lectures enable row level security;
alter table public.sanan_user_data enable row level security;

drop policy if exists "Profiles visible to owner and admins" on public.sanan_profiles;
create policy "Profiles visible to owner and admins" on public.sanan_profiles
for select to authenticated using (id = auth.uid() or public.sanan_is_admin());

drop policy if exists "Public lecture catalogue read" on public.sanan_lectures;
create policy "Public lecture catalogue read" on public.sanan_lectures
for select to anon, authenticated using (true);

drop policy if exists "Admins manage lectures" on public.sanan_lectures;
create policy "Admins manage lectures" on public.sanan_lectures
for all to authenticated using (public.sanan_is_admin()) with check (public.sanan_is_admin());

drop policy if exists "Users read own data" on public.sanan_user_data;
create policy "Users read own data" on public.sanan_user_data
for select to authenticated using (user_id = auth.uid() and not exists (
  select 1 from public.sanan_profiles p where p.id = auth.uid() and p.blocked
));

drop policy if exists "Users insert own data" on public.sanan_user_data;
create policy "Users insert own data" on public.sanan_user_data
for insert to authenticated with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);

drop policy if exists "Users update own data" on public.sanan_user_data;
create policy "Users update own data" on public.sanan_user_data
for update to authenticated
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
)
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);

grant usage on schema public to anon, authenticated;
grant select on public.sanan_lectures to anon, authenticated;
grant insert, update, delete on public.sanan_lectures to authenticated;
grant select on public.sanan_profiles to authenticated;
grant select, insert, update on public.sanan_user_data to authenticated;
grant execute on function public.sanan_is_admin() to anon, authenticated;
grant execute on function public.sanan_admin_set_role(uuid,text) to authenticated;
grant execute on function public.sanan_admin_set_blocked(uuid,boolean) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit)
values ('sanan-media','sanan-media',false,52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "Members view lecture videos" on storage.objects;
create policy "Members view lecture videos" on storage.objects
for select to authenticated using (
  bucket_id = 'sanan-media'
  and exists (select 1 from public.sanan_profiles p where p.id = auth.uid() and p.blocked = false)
);

drop policy if exists "Admins upload lecture videos" on storage.objects;
create policy "Admins upload lecture videos" on storage.objects
for insert to authenticated with check (bucket_id = 'sanan-media' and public.sanan_is_admin());

drop policy if exists "Admins update lecture videos" on storage.objects;
create policy "Admins update lecture videos" on storage.objects
for update to authenticated using (bucket_id = 'sanan-media' and public.sanan_is_admin())
with check (bucket_id = 'sanan-media' and public.sanan_is_admin());

drop policy if exists "Admins delete lecture videos" on storage.objects;
create policy "Admins delete lecture videos" on storage.objects
for delete to authenticated using (bucket_id = 'sanan-media' and public.sanan_is_admin());


-- SANAN EDU HUB: show new member welcomes for 14 days.
-- This function exposes only display names, profile photos, and join dates.
-- It never exposes member email addresses or account-management fields.

alter table public.sanan_profiles
  add column if not exists avatar_url text;

create or replace function public.sanan_recent_new_members()
returns table (
  id uuid,
  full_name text,
  avatar_url text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    coalesce(nullif(trim(p.full_name), ''), 'New Member') as full_name,
    p.avatar_url,
    p.created_at
  from public.sanan_profiles as p
  where p.role = 'member'
    and p.blocked = false
    and exists (
      select 1
      from public.sanan_profiles caller
      where caller.id = auth.uid()
        and caller.blocked = false
    )
    and p.created_at >= now() - interval '14 days'
  order by p.created_at desc
  limit 50;
$$;

revoke all on function public.sanan_recent_new_members() from public;
revoke all on function public.sanan_recent_new_members() from anon;
grant execute on function public.sanan_recent_new_members() to authenticated;

notify pgrst, 'reload schema';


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

