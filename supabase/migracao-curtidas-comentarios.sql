-- Curtidas nos comentários do feed (15/12/2026). Roda nos DOIS projetos:
-- Galeria Secreta e escuta-autoral (um de cada vez, no SQL Editor de cada um).
create table if not exists public.feed_comment_likes (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.feed_comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (comment_id, user_id)
);
create index if not exists feed_comment_likes_comment_idx on public.feed_comment_likes (comment_id);
alter table public.feed_comment_likes enable row level security;
grant select, insert, delete on public.feed_comment_likes to authenticated;
grant all on public.feed_comment_likes to service_role;
drop policy if exists "comment_likes_select" on public.feed_comment_likes;
create policy "comment_likes_select" on public.feed_comment_likes
  for select to authenticated using (true);
drop policy if exists "comment_likes_insert_own" on public.feed_comment_likes;
create policy "comment_likes_insert_own" on public.feed_comment_likes
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "comment_likes_delete_own" on public.feed_comment_likes;
create policy "comment_likes_delete_own" on public.feed_comment_likes
  for delete to authenticated using (user_id = auth.uid());
