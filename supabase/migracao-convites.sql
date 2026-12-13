-- Convite direto + busca de músicos — rode uma vez no SQL Editor
-- do Supabase (projeto escuta-autoral).

-- ============================================================
-- Escuta Autoral — Convite direto + busca de músicos
-- ============================================================
alter table public.profiles add column if not exists available_for_shows boolean not null default false;
alter table public.profiles add column if not exists format text not null default '';
grant select (available_for_shows, format), update (available_for_shows, format)
  on public.profiles to authenticated;

create table if not exists public.show_invites (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references public.profiles (id) on delete cascade,
  artist_id uuid not null references public.profiles (id) on delete cascade,
  show_date date not null,
  show_time text not null default '',
  fee text not null default '',
  message text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_show_invites_artist on public.show_invites (artist_id);
alter table public.show_invites enable row level security;
grant select, insert, update, delete on public.show_invites to authenticated;
grant all on public.show_invites to service_role;
drop policy if exists "show_invites_select" on public.show_invites;
create policy "show_invites_select" on public.show_invites
  for select to authenticated using (contractor_id = auth.uid() or artist_id = auth.uid());
drop policy if exists "show_invites_insert_contractor" on public.show_invites;
create policy "show_invites_insert_contractor" on public.show_invites
  for insert to authenticated with check (
    contractor_id = auth.uid()
    and artist_id <> auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_type = 'contractor')
    and not public.is_blocked_between(auth.uid(), artist_id)
  );
drop policy if exists "show_invites_update_artist" on public.show_invites;
create policy "show_invites_update_artist" on public.show_invites
  for update to authenticated using (artist_id = auth.uid())
  with check (artist_id = auth.uid());
drop policy if exists "show_invites_delete_contractor" on public.show_invites;
create policy "show_invites_delete_contractor" on public.show_invites
  for delete to authenticated using (contractor_id = auth.uid());
