-- Agenda de shows, avaliações e selo de verificado — rode uma vez
-- no SQL Editor do Supabase (projeto escuta-autoral).

-- ============================================================
-- Escuta Autoral — Agenda, avaliações e selo de verificado
-- ============================================================
alter table public.profiles add column if not exists is_verified boolean not null default false;
grant select (is_verified) on public.profiles to authenticated;
-- Só o administrador marca/desmarca o selo de verificado.
drop policy if exists "profiles_update_admin_verified" on public.profiles;
create policy "profiles_update_admin_verified" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
grant update (is_verified) on public.profiles to authenticated;

-- Agenda pública: shows confirmados (candidatura ou convite aceito).
create or replace function public.confirmed_shows()
returns table (
  source text,
  source_id uuid,
  title text,
  show_date date,
  show_time text,
  city text,
  neighborhood text,
  contractor_id uuid,
  artist_id uuid
)
language sql
security definer
set search_path = public
as $$
  select 'call', c.id, c.title, c.show_date, c.show_time, c.city, c.neighborhood,
         c.contractor_id, a.artist_id
  from public.show_applications a
  join public.show_calls c on c.id = a.call_id
  where a.status = 'accepted'
  union all
  select 'invite', i.id, 'Show confirmado', i.show_date, i.show_time, '', '',
         i.contractor_id, i.artist_id
  from public.show_invites i
  where i.status = 'accepted'
  order by show_date asc;
$$;
grant execute on function public.confirmed_shows() to authenticated;

-- Avaliações depois do show: cada lado avalia o outro uma vez por show.
create table if not exists public.show_ratings (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('call', 'invite')),
  source_id uuid not null,
  reviewer_id uuid not null references public.profiles (id) on delete cascade,
  reviewed_id uuid not null references public.profiles (id) on delete cascade,
  stars integer not null check (stars between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (source, source_id, reviewer_id)
);
create index if not exists idx_show_ratings_reviewed on public.show_ratings (reviewed_id);
alter table public.show_ratings enable row level security;
grant select, insert, delete on public.show_ratings to authenticated;
grant all on public.show_ratings to service_role;
drop policy if exists "show_ratings_select" on public.show_ratings;
create policy "show_ratings_select" on public.show_ratings
  for select to authenticated using (true);
drop policy if exists "show_ratings_insert_party" on public.show_ratings;
create policy "show_ratings_insert_party" on public.show_ratings
  for insert to authenticated with check (
    reviewer_id = auth.uid()
    and reviewed_id <> auth.uid()
    and (
      (source = 'call' and exists (
        select 1 from public.show_applications a
        join public.show_calls c on c.id = a.call_id
        where c.id = source_id and a.status = 'accepted'
          and ((c.contractor_id = auth.uid() and a.artist_id = reviewed_id)
            or (a.artist_id = auth.uid() and c.contractor_id = reviewed_id))
      ))
      or (source = 'invite' and exists (
        select 1 from public.show_invites i
        where i.id = source_id and i.status = 'accepted'
          and ((i.contractor_id = auth.uid() and i.artist_id = reviewed_id)
            or (i.artist_id = auth.uid() and i.contractor_id = reviewed_id))
      ))
    )
  );
drop policy if exists "show_ratings_delete_own" on public.show_ratings;
create policy "show_ratings_delete_own" on public.show_ratings
  for delete to authenticated using (reviewer_id = auth.uid() or public.is_admin());
