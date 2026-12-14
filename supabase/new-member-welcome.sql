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
    and p.created_at >= now() - interval '14 days'
  order by p.created_at desc
  limit 50;
$$;

revoke all on function public.sanan_recent_new_members() from public;
revoke all on function public.sanan_recent_new_members() from anon;
grant execute on function public.sanan_recent_new_members() to authenticated;

notify pgrst, 'reload schema';