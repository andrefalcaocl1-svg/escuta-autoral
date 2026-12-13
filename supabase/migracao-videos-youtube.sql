-- Vídeos do YouTube no perfil e no feed — rode uma vez no SQL Editor
-- do Supabase (projeto escuta-autoral).

-- ============================================================
-- Escuta Autoral — Vídeos do YouTube no perfil
-- O artista cola o link do vídeo: ele abre dentro do perfil e
-- também aparece no feed (post automático kind='youtube').
-- ============================================================

create table if not exists public.profile_videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  youtube_id text not null check (youtube_id ~ '^[a-zA-Z0-9_-]{11}$'),
  title text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_profile_videos_user
  on public.profile_videos (user_id, created_at desc);

alter table public.profile_videos enable row level security;

grant select, insert, delete on public.profile_videos to authenticated;
grant all on public.profile_videos to service_role;

drop policy if exists "profile_videos_select" on public.profile_videos;
create policy "profile_videos_select" on public.profile_videos
  for select to authenticated using (
    user_id = auth.uid()
    or not public.is_blocked_between(auth.uid(), user_id)
  );

drop policy if exists "profile_videos_insert_own" on public.profile_videos;
create policy "profile_videos_insert_own" on public.profile_videos
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "profile_videos_delete_own" on public.profile_videos;
create policy "profile_videos_delete_own" on public.profile_videos
  for delete to authenticated using (user_id = auth.uid());

-- O feed aceita o aviso de vídeo novo.
alter table public.feed_posts drop constraint if exists feed_posts_kind_check;
alter table public.feed_posts add constraint feed_posts_kind_check
  check (kind in ('post', 'gallery', 'user', 'youtube'));

create or replace function public.feed_on_new_profile_video()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.feed_posts (author_id, kind, body, link_url)
  values (new.user_id, 'youtube', new.title,
          'https://www.youtube.com/watch?v=' || new.youtube_id);
  return new;
end;
$$;

drop trigger if exists feed_new_profile_video on public.profile_videos;
create trigger feed_new_profile_video
  after insert on public.profile_videos
  for each row execute function public.feed_on_new_profile_video();
