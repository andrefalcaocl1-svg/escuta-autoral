-- Pedir para usar o perfil de outro artista/banda.
create table if not exists public.profile_access (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (requester_id, target_id),
  check (requester_id <> target_id)
);
alter table public.profile_access enable row level security;
drop policy if exists profile_access_select on public.profile_access;
create policy profile_access_select on public.profile_access for select to authenticated
  using (requester_id = auth.uid() or target_id = auth.uid());
drop policy if exists profile_access_insert on public.profile_access;
create policy profile_access_insert on public.profile_access for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');
drop policy if exists profile_access_update on public.profile_access;
create policy profile_access_update on public.profile_access for update to authenticated
  using (target_id = auth.uid()) with check (target_id = auth.uid());
drop policy if exists profile_access_delete on public.profile_access;
create policy profile_access_delete on public.profile_access for delete to authenticated
  using (requester_id = auth.uid() or target_id = auth.uid());
grant select, insert, update, delete on public.profile_access to authenticated;
