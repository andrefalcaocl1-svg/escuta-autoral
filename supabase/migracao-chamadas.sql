-- Chamadas de show — rode uma vez no SQL Editor do Supabase
-- (projeto escuta-autoral).

-- ============================================================
-- Escuta Autoral — Chamadas de show
-- Contratante posta a vaga; músicos se candidatam; contratante
-- aceita ou recusa. Um músico só se candidata uma vez por chamada.
-- ============================================================
create table if not exists public.show_calls (
  id uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  show_date date not null,
  show_time text not null default '',
  city text not null default '',
  neighborhood text not null default '',
  fee text not null default '',
  styles text not null default '',
  format text not null default '',
  description text not null default '',
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);
create index if not exists idx_show_calls_date on public.show_calls (show_date);
alter table public.show_calls enable row level security;
grant select, insert, update, delete on public.show_calls to authenticated;
grant all on public.show_calls to service_role;
drop policy if exists "show_calls_select" on public.show_calls;
create policy "show_calls_select" on public.show_calls
  for select to authenticated using (
    contractor_id = auth.uid()
    or not public.is_blocked_between(auth.uid(), contractor_id)
  );
drop policy if exists "show_calls_insert_contractor" on public.show_calls;
create policy "show_calls_insert_contractor" on public.show_calls
  for insert to authenticated with check (
    contractor_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_type = 'contractor')
  );
drop policy if exists "show_calls_update_own" on public.show_calls;
create policy "show_calls_update_own" on public.show_calls
  for update to authenticated using (contractor_id = auth.uid())
  with check (contractor_id = auth.uid());
drop policy if exists "show_calls_delete_own" on public.show_calls;
create policy "show_calls_delete_own" on public.show_calls
  for delete to authenticated using (contractor_id = auth.uid() or public.is_admin());

create table if not exists public.show_applications (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.show_calls (id) on delete cascade,
  artist_id uuid not null references public.profiles (id) on delete cascade,
  message text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (call_id, artist_id)
);
create index if not exists idx_show_applications_call on public.show_applications (call_id);
alter table public.show_applications enable row level security;
grant select, insert, update, delete on public.show_applications to authenticated;
grant all on public.show_applications to service_role;
drop policy if exists "show_applications_select" on public.show_applications;
create policy "show_applications_select" on public.show_applications
  for select to authenticated using (
    artist_id = auth.uid()
    or exists (select 1 from public.show_calls c where c.id = call_id and c.contractor_id = auth.uid())
  );
drop policy if exists "show_applications_insert_artist" on public.show_applications;
create policy "show_applications_insert_artist" on public.show_applications
  for insert to authenticated with check (
    artist_id = auth.uid()
    and exists (
      select 1 from public.show_calls c
      where c.id = call_id and c.status = 'open'
        and not public.is_blocked_between(auth.uid(), c.contractor_id)
    )
  );
drop policy if exists "show_applications_update_contractor" on public.show_applications;
create policy "show_applications_update_contractor" on public.show_applications
  for update to authenticated using (
    exists (select 1 from public.show_calls c where c.id = call_id and c.contractor_id = auth.uid())
  ) with check (
    exists (select 1 from public.show_calls c where c.id = call_id and c.contractor_id = auth.uid())
  );
drop policy if exists "show_applications_delete_own" on public.show_applications;
create policy "show_applications_delete_own" on public.show_applications
  for delete to authenticated using (artist_id = auth.uid());

alter table public.show_applications add column if not exists updated_at timestamptz not null default now();
