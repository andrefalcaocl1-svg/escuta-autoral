-- Ano do álbum + galeria de fotos do perfil — rode uma vez no SQL
-- Editor do Supabase (projeto escuta-autoral).

-- ============================================================
-- Escuta Autoral — Ano do álbum + galeria de fotos do perfil
-- ============================================================

alter table public.galleries add column if not exists release_year integer
  check (release_year is null or (release_year >= 1900 and release_year <= 2100));

create table if not exists public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  storage_path text not null,
  caption text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_profile_photos_user
  on public.profile_photos (user_id, created_at desc);

alter table public.profile_photos enable row level security;

grant select, insert, delete on public.profile_photos to authenticated;
grant all on public.profile_photos to service_role;

drop policy if exists "profile_photos_select" on public.profile_photos;
create policy "profile_photos_select" on public.profile_photos
  for select to authenticated using (
    user_id = auth.uid()
    or not public.is_blocked_between(auth.uid(), user_id)
  );

drop policy if exists "profile_photos_insert_own" on public.profile_photos;
create policy "profile_photos_insert_own" on public.profile_photos
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "profile_photos_delete_own" on public.profile_photos;
create policy "profile_photos_delete_own" on public.profile_photos
  for delete to authenticated using (user_id = auth.uid());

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
  cover_path text,
  release_year integer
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
    g.cover_path,
    g.release_year
  from public.galleries g
  join public.profiles p on p.id = g.owner_id
  left join public.communities c on c.id = g.community_id
  where g.owner_id <> auth.uid()
    and not public.is_blocked_between(auth.uid(), g.owner_id)
  order by g.created_at desc;
$$;

revoke all on function public.discover_galleries() from public;
grant execute on function public.discover_galleries() to authenticated;
