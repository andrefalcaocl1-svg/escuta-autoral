create table if not exists public.feed_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.feed_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists feed_comments_post_idx on public.feed_comments (post_id, created_at);
alter table public.feed_comments enable row level security;
grant select, insert, delete on public.feed_comments to authenticated;
grant all on public.feed_comments to service_role;
drop policy if exists "comments_select" on public.feed_comments;
create policy "comments_select" on public.feed_comments for select to authenticated using (true);
drop policy if exists "comments_insert_own" on public.feed_comments;
create policy "comments_insert_own" on public.feed_comments for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "comments_delete_own" on public.feed_comments;
create policy "comments_delete_own" on public.feed_comments for delete to authenticated using (user_id = auth.uid());
