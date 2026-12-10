-- PitchsideGM cloud saves (Phase 13).
-- Run once in a Supabase project: Dashboard → SQL Editor → paste → Run.
--
-- Two pieces:
--   public.cloud_saves   one small row per save, so the save list loads instantly
--   storage bucket saves  the compressed save files, at <user id>/<save id>.pitchside
-- Row-level security: every signed-in player can see and change only their own rows
-- and files. The site's "anon" key is public by design; these policies are what keep
-- one player's saves away from another.

create table if not exists public.cloud_saves (
  user_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  save_id     text        not null,
  name        text        not null,
  club_id     text        not null,
  club_name   text        not null,
  season      text        not null,
  game_date   date        not null,
  start_mode  text        not null,
  size_bytes  integer     not null check (size_bytes > 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, save_id)
);

alter table public.cloud_saves enable row level security;

create policy "players read their own saves" on public.cloud_saves
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "players add their own saves" on public.cloud_saves
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "players update their own saves" on public.cloud_saves
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "players delete their own saves" on public.cloud_saves
  for delete to authenticated using ((select auth.uid()) = user_id);

-- A private bucket. 50 MB per file is the free plan's upload limit; a compressed save
-- is a few megabytes even after many seasons.
insert into storage.buckets (id, name, public, file_size_limit)
values ('saves', 'saves', false, 52428800)
on conflict (id) do nothing;

-- Files live in a folder named after the player's user id.
create policy "players read their own save files" on storage.objects
  for select to authenticated
  using (bucket_id = 'saves' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "players upload their own save files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'saves' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "players replace their own save files" on storage.objects
  for update to authenticated
  using (bucket_id = 'saves' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "players delete their own save files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'saves' and (storage.foldername(name))[1] = (select auth.uid())::text);
