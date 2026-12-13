-- Capa do álbum + ordem das faixas — rode isto uma vez no SQL Editor
-- do Supabase (projeto escuta-autoral). Se já rodou a parte da capa,
-- pode rodar de novo sem problema.
alter table public.photos add column if not exists track_order integer;
alter table public.galleries add column if not exists cover_path text;

-- Permite o dono atualizar as próprias faixas (mudar a ordem).
drop policy if exists "photos_update_own" on public.photos;
create policy "photos_update_own" on public.photos
  for update to authenticated using (owner_id = auth.uid())
  with check (owner_id = auth.uid());


drop function if exists public.discover_galleries();
create function public.discover_galleries()
returns table (
  gallery_id uuid,
  title text,
  description text,
  owner_id uuid,
  owner_name text,
  owner_avatar_url text,
  owner_bio text,
  created_at timestamptz,
  community_id uuid,
  community_name text,
  cover_path text
)
language sql
security definer
set search_path = public
as $$
  select
    g.id, g.title, g.description, g.owner_id,
    coalesce(nullif(p.display_name, ''), 'Usuário'),
    p.avatar_url, p.bio,
    g.created_at,
    g.community_id,
    c.name,
    g.cover_path
  from public.galleries g
  join public.profiles p on p.id = g.owner_id
  left join public.communities c on c.id = g.community_id
  where g.owner_id <> auth.uid()
    and not public.is_blocked_between(auth.uid(), g.owner_id)
  order by g.created_at desc;
$$;

revoke all on function public.discover_galleries() from public;
grant execute on function public.discover_galleries() to authenticated;

drop function if exists public.get_shared_gallery(text, text);
create function public.get_shared_gallery(p_token text, p_password_hash text default null)
returns table (
  gallery_id uuid,
  title text,
  description text,
  owner_name text,
  storage_path text,
  caption text,
  media_type text,
  duration_seconds integer,
  photo_created_at timestamptz,
  cover_path text
)
language sql
security definer
set search_path = public
as $$
  select
    g.id, g.title, g.description,
    coalesce(nullif(p.display_name, ''), 'Usuário'),
    ph.storage_path, ph.caption, ph.media_type, ph.duration_seconds, ph.created_at, g.cover_path
  from public.shares s
  join public.galleries g on g.id = s.gallery_id
  join public.profiles p on p.id = g.owner_id
  left join public.photos ph on ph.gallery_id = g.id
  where s.token = p_token
    and (s.expires_at is null or s.expires_at > now())
    and (s.password_hash is null or s.password_hash = p_password_hash)
  order by ph.created_at asc;
$$;

revoke all on function public.get_shared_gallery(text, text) from public;
grant execute on function public.get_shared_gallery(text, text) to anon, authenticated;
