-- SANAN EDU HUB student leaderboard
-- Run this once in Supabase SQL Editor after the website update is merged.
-- Only students who join are listed. Email addresses and private study data are never stored here.

create table if not exists public.sanan_leaderboard (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 24),
  points integer not null default 0 check (points >= 0),
  quizzes_completed integer not null default 0 check (quizzes_completed >= 0),
  average_score numeric(5,2) not null default 0 check (average_score >= 0 and average_score <= 100),
  cards_mastered integer not null default 0 check (cards_mastered >= 0),
  updated_at timestamptz not null default now()
);

alter table public.sanan_leaderboard enable row level security;

drop policy if exists "Members view leaderboard" on public.sanan_leaderboard;
create policy "Members view leaderboard" on public.sanan_leaderboard
for select to authenticated using (
  exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);

drop policy if exists "Members join own leaderboard entry" on public.sanan_leaderboard;
create policy "Members join own leaderboard entry" on public.sanan_leaderboard
for insert to authenticated with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);

drop policy if exists "Members update own leaderboard entry" on public.sanan_leaderboard;
create policy "Members update own leaderboard entry" on public.sanan_leaderboard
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

drop policy if exists "Members leave own leaderboard entry" on public.sanan_leaderboard;
create policy "Members leave own leaderboard entry" on public.sanan_leaderboard
for delete to authenticated using (
  user_id = auth.uid()
  and exists (
    select 1 from public.sanan_profiles p
    where p.id = auth.uid() and p.blocked = false
  )
);

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.sanan_leaderboard to authenticated;
