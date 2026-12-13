-- Projetos coletivos + conta de produtor — rode uma vez no SQL Editor.

-- Conta de produtor (terceiro tipo).
alter table public.profiles drop constraint if exists profiles_account_type_check;
alter table public.profiles add constraint profiles_account_type_check
  check (account_type in ('artist', 'contractor', 'producer'));

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.profiles where is_demo = false;
  insert into public.profiles (id, email, display_name, bio, account_type, is_admin)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1)),
    '',
    case when new.raw_user_meta_data ->> 'account_type' in ('contractor', 'producer')
      then new.raw_user_meta_data ->> 'account_type' else 'artist' end,
    v_count = 0
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Projeto: perfil coletivo. kind artist = banda/projeto artístico;
-- kind venue = equipe da casa de show (só produtores entram).
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('artist', 'venue')),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '',
  city text not null default '',
  styles text not null default '',
  avatar_path text,
  created_at timestamptz not null default now()
);
create index if not exists idx_projects_owner on public.projects (owner_id);

create table if not exists public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  source text not null default 'invite' check (source in ('invite', 'request')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, user_id)
);
create index if not exists idx_project_members_user on public.project_members (user_id, status);
create index if not exists idx_project_members_project on public.project_members (project_id, status);

create table if not exists public.project_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists idx_project_messages on public.project_messages (project_id, created_at);

alter table public.feed_posts add column if not exists project_id uuid references public.projects (id) on delete set null;
alter table public.galleries add column if not exists project_id uuid references public.projects (id) on delete set null;

create or replace function public.is_project_member(p_project uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.project_members m
    where m.project_id = p_project and m.user_id = p_user and m.status = 'accepted'
  ) or exists (
    select 1 from public.projects pr where pr.id = p_project and pr.owner_id = p_user
  );
$$;

create or replace function public.is_project_admin(p_project uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.projects pr where pr.id = p_project and pr.owner_id = p_user
  ) or exists (
    select 1 from public.project_members m
    where m.project_id = p_project and m.user_id = p_user
      and m.status = 'accepted' and m.role = 'admin'
  );
$$;

-- Quem pode entrar: projeto artístico aceita artista e produtor;
-- equipe da casa aceita só produtor.
create or replace function public.can_join_project(p_project uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.projects pr
    join public.profiles pf on pf.id = p_user
    where pr.id = p_project
      and ((pr.kind = 'artist' and pf.account_type in ('artist', 'producer'))
        or (pr.kind = 'venue' and pf.account_type = 'producer'))
  );
$$;

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_messages enable row level security;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.project_members to authenticated;
grant select, insert, delete on public.project_messages to authenticated;
grant all on public.projects, public.project_members, public.project_messages to service_role;

drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects for select to authenticated using (true);
drop policy if exists "projects_insert" on public.projects;
create policy "projects_insert" on public.projects for insert to authenticated
  with check (
    owner_id = auth.uid()
    and ((kind = 'artist' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_type = 'artist'))
      or (kind = 'venue' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_type = 'contractor')))
  );
drop policy if exists "projects_update" on public.projects;
create policy "projects_update" on public.projects for update to authenticated
  using (public.is_project_member(id, auth.uid()))
  with check (public.is_project_member(id, auth.uid()));
drop policy if exists "projects_delete" on public.projects;
create policy "projects_delete" on public.projects for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists "project_members_select" on public.project_members;
create policy "project_members_select" on public.project_members for select to authenticated
  using (status = 'accepted' or user_id = auth.uid() or public.is_project_admin(project_id, auth.uid()));
drop policy if exists "project_members_insert" on public.project_members;
create policy "project_members_insert" on public.project_members for insert to authenticated
  with check (
    public.can_join_project(project_id, user_id)
    and (
      (source = 'request' and user_id = auth.uid() and status = 'pending')
      or (source = 'invite' and status = 'pending' and public.is_project_admin(project_id, auth.uid()))
    )
  );
drop policy if exists "project_members_update" on public.project_members;
create policy "project_members_update" on public.project_members for update to authenticated
  using (
    (source = 'invite' and user_id = auth.uid())
    or (source = 'request' and public.is_project_admin(project_id, auth.uid()))
    or public.is_project_admin(project_id, auth.uid())
  )
  with check (public.can_join_project(project_id, user_id));
drop policy if exists "project_members_delete" on public.project_members;
create policy "project_members_delete" on public.project_members for delete to authenticated
  using (user_id = auth.uid() or public.is_project_admin(project_id, auth.uid()));

drop policy if exists "project_messages_select" on public.project_messages;
create policy "project_messages_select" on public.project_messages for select to authenticated
  using (public.is_project_member(project_id, auth.uid()));
drop policy if exists "project_messages_insert" on public.project_messages;
create policy "project_messages_insert" on public.project_messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_project_member(project_id, auth.uid()));
drop policy if exists "project_messages_delete" on public.project_messages;
create policy "project_messages_delete" on public.project_messages for delete to authenticated
  using (sender_id = auth.uid() or public.is_project_admin(project_id, auth.uid()));

-- Membros postam no feed como o projeto e mexem nos álbuns do projeto.
drop policy if exists "feed_insert_project_member" on public.feed_posts;
create policy "feed_insert_project_member" on public.feed_posts for insert to authenticated
  with check (
    author_id = auth.uid()
    and (project_id is null or public.is_project_member(project_id, auth.uid()))
  );
drop policy if exists "galleries_project_member" on public.galleries;
create policy "galleries_project_member" on public.galleries for all to authenticated
  using (project_id is not null and public.is_project_member(project_id, auth.uid()))
  with check (
    project_id is not null and public.is_project_member(project_id, auth.uid())
    and exists (select 1 from public.projects pr where pr.id = project_id and pr.kind = 'artist')
  );
drop policy if exists "photos_project_member" on public.photos;
create policy "photos_project_member" on public.photos for all to authenticated
  using (exists (
    select 1 from public.galleries g
    where g.id = gallery_id and g.project_id is not null
      and public.is_project_member(g.project_id, auth.uid())
  ))
  with check (exists (
    select 1 from public.galleries g
    where g.id = gallery_id and g.project_id is not null
      and public.is_project_member(g.project_id, auth.uid())
  ));

-- O que o artista toca.
alter table public.profiles add column if not exists instrument text not null default '';
grant select (instrument), update (instrument) on public.profiles to authenticated;
