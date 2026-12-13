-- ============================================================================
-- ESCUTA AUTORAL — schema.sql
-- Rede social dos músicos independentes, baseada na estrutura da
-- Galeria Nudista: por dentro, as tabelas galleries/photos guardam os
-- ÁLBUNS e as FAIXAS (músicas) — os nomes internos foram mantidos para
-- preservar RLS, comunidades, amizade, chat, moderação
-- transparente e perfis demo exatamente como já funcionavam.
-- Rode este arquivo INTEIRO no Supabase Dashboard > SQL Editor > New query.
-- Pré-requisito: projeto Supabase criado (plano gratuito serve).
-- Ordem: extensões -> tabelas -> trigger de perfil -> RLS -> funções RPC
--        -> buckets de Storage -> políticas de Storage.
-- Não há nenhuma credencial neste arquivo.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- TABELAS
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null default '',
  bio text not null default '',
  -- Cidade do artista (ex.: Rio de Janeiro, RJ).
  city text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ÁLBUNS PÚBLICOS: todo álbum é público para os usuários logados —
-- qualquer pessoa ouve e pode curtir, sem pedido de acesso. A coluna
-- is_private ficou só por compatibilidade interna e é sempre false.
create table if not exists public.galleries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text not null default '',
  is_private boolean not null default false,
  -- Capa do álbum: caminho da imagem no bucket album-tracks.
  cover_path text,
  -- Ano do álbum, preenchido pelo dono.
  release_year integer check (release_year is null or (release_year >= 1900 and release_year <= 2100)),
  created_at timestamptz not null default now()
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid not null references public.galleries (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  storage_path text not null,
  caption text not null default '',
  -- Faixa do álbum: 'audio' (MP3/WAV/OGG/M4A/AAC/FLAC/Opus, até 50 MB).
  -- 'photo'/'video' ficam só por compatibilidade interna. O álbum é
  -- público: qualquer usuário logado ouve a música (RLS abaixo). A
  -- coluna caption guarda o NOME da música.
  media_type text not null default 'audio'
    check (media_type in ('audio', 'photo', 'video')),
  -- Duração da música em segundos.
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  -- Posição da faixa no álbum, definida pelo dono arrastando as faixas.
  track_order integer,
  created_at timestamptz not null default now()
);

alter table public.photos
  add column if not exists media_type text not null default 'audio'
    check (media_type in ('audio', 'photo', 'video'));
alter table public.photos
  add column if not exists duration_seconds integer
    check (duration_seconds is null or duration_seconds >= 0);

create index if not exists idx_galleries_owner
  on public.galleries (owner_id);
create index if not exists idx_photos_gallery
  on public.photos (gallery_id);

-- Links de compartilhamento. A senha NÃO é guardada em texto claro:
-- o frontend grava o hash SHA-256 da senha (ver src/lib/supabase.ts).
-- Um link sem senha tem password_hash nulo.
create table if not exists public.shares (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid not null references public.galleries (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique,
  password_hash text,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- Reações com emojis nas fotos: uma reação por usuário por foto
-- (unique em photo_id + user_id). Apagar a foto ou o usuário apaga
-- as reações em cascata; apagar a galeria apaga as fotos e as reações.
create table if not exists public.photo_reactions (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null
    check (emoji in ('❤️', '😂', '😮', '😢', '🔥', '👏', '😍')),
  created_at timestamptz not null default now(),
  unique (photo_id, user_id)
);

create index if not exists idx_photo_reactions_photo
  on public.photo_reactions (photo_id);

-- ---------------------------------------------------------------------------
-- UMA REAÇÃO POR USUÁRIO POR FOTO — ENDURECIMENTO (correção de bug)
-- O que estava errado: a grade e a visualização ampliada montam DUAS
-- barras de reação para a mesma foto, cada uma com seu próprio estado
-- e sem se sincronizar — depois de trocar a reação na ampliada, a
-- grade continuava mostrando a antiga, parecendo que a pessoa tinha
-- reagido com dois emojis. Além disso, nada garantia a constraint
-- unique em bancos que rodaram um schema.sql antigo (create table if
-- not exists não a adiciona depois).
--
-- 1) Limpa duplicatas antigas, se existirem: fica só a reação mais
--    recente de cada par (photo_id, user_id).
-- ---------------------------------------------------------------------------

delete from public.photo_reactions pr
using public.photo_reactions other
where pr.photo_id = other.photo_id
  and pr.user_id = other.user_id
  and pr.created_at < other.created_at;

delete from public.photo_reactions pr
where exists (
  select 1 from public.photo_reactions other
  where other.photo_id = pr.photo_id
    and other.user_id = pr.user_id
    and other.created_at = pr.created_at
    and other.id > pr.id
);

-- 2) Garante a constraint unique mesmo em bancos antigos.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'photo_reactions_photo_id_user_id_key'
      and conrelid = 'public.photo_reactions'::regclass
  ) then
    alter table public.photo_reactions
      add constraint photo_reactions_photo_id_user_id_key
      unique (photo_id, user_id);
  end if;
end $$;

-- 3) Troca atômica de reação, numa só transação: tocar no mesmo emoji
--    remove a reação; tocar noutro SUBSTITUI a anterior — nunca soma
--    uma segunda linha. O frontend (src/lib/reactions.ts) usa esta
--    função primeiro e só usa o upsert direto como reserva, caso o
--    banco ainda não tenha rodado este schema.sql.
--    SECURITY DEFINER porque o RLS só deixa mexer na própria reação —
--    a função verifica o acesso à foto antes (dono ou aprovado) e só
--    mexe na reação de quem chamou (auth.uid()).
create or replace function public.toggle_photo_reaction(p_photo_id uuid, p_emoji text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current text;
  v_can_view boolean;
begin
  if p_emoji not in ('❤️', '😂', '😮', '😢', '🔥', '👏', '😍') then
    raise exception 'emoji inválido';
  end if;

  select exists (
    select 1 from public.photos ph
    where ph.id = p_photo_id
      and not public.is_blocked_between(auth.uid(), ph.owner_id)
  ) into v_can_view;
  if not v_can_view then
    raise exception 'não é possível curtir esta música';
  end if;

  select emoji into v_current
  from public.photo_reactions
  where photo_id = p_photo_id and user_id = auth.uid();

  if v_current = p_emoji then
    delete from public.photo_reactions
    where photo_id = p_photo_id and user_id = auth.uid();
    return null;
  end if;

  insert into public.photo_reactions (photo_id, user_id, emoji)
  values (p_photo_id, auth.uid(), p_emoji)
  on conflict (photo_id, user_id)
  do update set emoji = excluded.emoji, created_at = now();
  return p_emoji;
end;
$$;

revoke all on function public.toggle_photo_reaction(uuid, text) from public;
grant execute on function public.toggle_photo_reaction(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- CHAT DIRETO ENTRE USUÁRIOS (mensagens de texto)
-- Uma conversa é o par (remetente, destinatário); não há tabela separada
-- de conversas — o app agrupa as mensagens por par. Apagar um usuário
-- apaga as mensagens dele em cascata.
-- Regra de quem pode conversar com quem: SÓ AMIGOS (pedido de amizade
-- aceito) e sem bloqueio entre os dois — ver friendships/user_blocks e
-- o RLS de messages abaixo.
-- ---------------------------------------------------------------------------

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_sender
  on public.messages (sender_id, created_at);
create index if not exists idx_messages_receiver
  on public.messages (receiver_id, created_at);

-- ---------------------------------------------------------------------------
-- AMIZADE E BLOQUEIO
-- friendships: pedido de amizade entre dois usuários.
--   status: pending (aguardando) | accepted (amigos) | rejected (recusado)
--   Só existe UMA linha por par de pessoas, em qualquer direção (índice
--   único abaixo). O chat só funciona entre amigos (status accepted) —
--   regra aplicada no RLS de messages, não só na tela.
-- user_blocks: quem bloqueou quem. Bloquear desfaz a amizade/pedido,
--   revoga pedidos de acesso às galerias entre os dois (trigger abaixo)
--   e impede mensagens, novos pedidos de amizade e novos pedidos de
--   acesso. Só quem bloqueou vê a própria lista de bloqueados.
-- ---------------------------------------------------------------------------

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requester_id <> addressee_id)
);

create unique index if not exists idx_friendships_pair
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists idx_friendships_addressee
  on public.friendships (addressee_id, status);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- ---------------------------------------------------------------------------
-- COMUNIDADES
-- Qualquer usuário logado pode criar uma comunidade com um nome e um tema
-- livre (texto escolhido por quem cria). Qualquer usuário logado pode
-- entrar/sair livremente (sem aprovação). Só quem é MEMBRO da comunidade
-- pode criar álbum dentro dela — o álbum é público, como todos os
-- álbuns do site: qualquer usuário logado ouve e pode curtir.
-- Apagar a comunidade não apaga os álbuns: eles viram álbuns pessoais
-- (community_id fica null). Apagar o criador apaga a comunidade em cascata.
-- ---------------------------------------------------------------------------

create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  theme text not null default '',
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.community_members (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (community_id, user_id)
);

create index if not exists idx_communities_creator
  on public.communities (creator_id);
create index if not exists idx_community_members_community
  on public.community_members (community_id);
create index if not exists idx_community_members_user
  on public.community_members (user_id);

-- Galeria dentro de uma comunidade (null = galeria pessoal).
-- Para bancos que já rodaram o schema antes das comunidades: adiciona a
-- coluna sem apagar nada (as galerias antigas ficam como pessoais).
alter table public.galleries
  add column if not exists community_id uuid references public.communities (id) on delete set null;

create index if not exists idx_galleries_community
  on public.galleries (community_id);

-- ---------------------------------------------------------------------------
-- PERFIS DE DEMONSTRAÇÃO (is_demo)
-- Perfis falsos criados pelo seed (scripts/seed-demo-users.mjs ou
-- supabase/seed-demo.sql). is_demo=true marca um perfil como demonstração.
-- A flag é só interna: os perfis demo NÃO mostram nenhum selo na
-- interface — parecem perfis normais. A flag só controla o comportamento:
--   * SOMENTE pedidos de AMIZADE para perfis de demonstração são aceitos
--     automaticamente (ver accept_demo_friend_requests abaixo), para dar
--     para testar o chat com o perfil demo.
-- Os álbuns são públicos, então não há pedido de acesso.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_demo boolean not null default false;

-- Administrador da moderação (ver seção MODERAÇÃO abaixo): false para
-- todo mundo por padrão. O PRIMEIRO usuário real cadastrado vira admin
-- automaticamente (ver handle_new_user abaixo) — e-mails de demonstração
-- (*.demo@escuta-autoral.demo) NUNCA viram admin sozinhos. Para dar
-- admin a outra conta depois, rode no SQL Editor:
--   update public.profiles set is_admin = true where id = '<uuid-da-conta>';
-- (o uuid aparece em Authentication > Users, ou rode:
--  select id, display_name from public.profiles;)
-- Para tirar: update public.profiles set is_admin = false where id = '...';
alter table public.profiles
  add column if not exists is_admin boolean not null default false;

create index if not exists idx_profiles_is_demo
  on public.profiles (is_demo) where is_demo;

-- Nome de usuário INTERNO dos perfis de demonstração (ex.: marina-souza).
-- Ele existe só para o administrador encontrar e entrar no perfil demo
-- pela página "Perfis demo" sem precisar de e-mail e senha. NÃO é
-- mostrado para os outros usuários: o perfil público continua sendo só
-- nome, foto e descrição, sem selo nem qualquer aviso de demonstração.
-- Usuários reais ficam com username null. A coluna também não tem
-- SELECT para authenticated (ver GRANTS no fim do arquivo): só a Edge
-- Function admin-demo-profiles, depois de confirmar que quem chamou é
-- administrador, lê e grava esse campo.
alter table public.profiles
  add column if not exists username text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_username_format'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_username_format
      check (username is null or username ~ '^[a-z0-9][a-z0-9-]{2,39}$');
  end if;
end
$$;

create unique index if not exists idx_profiles_username_unique
  on public.profiles (username)
  where username is not null;

-- Perfis demo que já existiam (seed) ganham o nome de usuário interno a
-- partir do nome exibido: "Marina Souza" -> marina-souza, "Débora" ->
-- debora. Se o nome já estiver em uso, acrescenta -2, -3, ... Rodar o
-- schema de novo não muda quem já tem username.
do $$
declare
  r record;
  v_base text;
  v_candidate text;
  v_suffix integer;
begin
  for r in
    select id, display_name
    from public.profiles
    where is_demo = true and (username is null or username = '')
    order by created_at, id
  loop
    v_base := trim(both '-' from regexp_replace(
      lower(translate(
        coalesce(nullif(r.display_name, ''), 'perfil demo'),
        'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
        'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'
      )),
      '[^a-z0-9]+', '-', 'g'
    ));
    if v_base = '' then
      v_base := 'perfil-demo';
    end if;
    v_base := left(v_base, 40);
    v_base := trim(both '-' from v_base);
    if length(v_base) < 3 then
      v_base := v_base || '-demo';
    end if;

    v_candidate := v_base;
    v_suffix := 2;
    while exists (select 1 from public.profiles where username = v_candidate) loop
      v_candidate := left(v_base, 36) || '-' || v_suffix::text;
      v_suffix := v_suffix + 1;
    end loop;

    update public.profiles set username = v_candidate where id = r.id;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- TRIGGER: cria o perfil automaticamente quando um usuário se cadastra
-- (Auth -> auth.users). O nome inicial vem do metadata do cadastro.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, bio, account_type, is_admin)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    '',
    case when new.raw_user_meta_data ->> 'account_type' = 'contractor' then 'contractor' else 'artist' end,
    -- PRIMEIRO usuário real vira administrador da moderação
    -- automaticamente: só se ainda não existir nenhum admin E o e-mail
    -- não for de demonstração (*.demo@escuta-autoral.demo — os perfis
    -- falsos do seed nunca viram admin sozinhos). Se o site já tiver um
    -- admin, os cadastros seguintes nascem com is_admin = false.
    -- Para dar admin a outra conta depois, ver o comentário da coluna
    -- is_admin acima (update manual no SQL Editor).
    (
      not exists (select 1 from public.profiles where is_admin = true)
      and new.email not like '%.demo@escuta-autoral.demo'
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- AMIZADE/BLOQUEIO — funções auxiliares e triggers
-- SECURITY DEFINER para o RLS de messages conseguir
-- consultar amizade e bloqueio nos dois sentidos sem recursão de RLS
-- (a lista de bloqueados, por exemplo, só é visível para quem bloqueou).
-- ---------------------------------------------------------------------------

create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = p_a and f.addressee_id = p_b)
        or (f.requester_id = p_b and f.addressee_id = p_a))
  );
$$;

create or replace function public.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

revoke all on function public.are_friends(uuid, uuid) from public;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
revoke all on function public.is_blocked_between(uuid, uuid) from public;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;

-- Só quem RECEBEU o pedido pode aceitar/recusar; ninguém muda os
-- participantes nem aceita o próprio pedido.
create or replace function public.validate_friendship_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.requester_id <> old.requester_id or new.addressee_id <> old.addressee_id then
    raise exception 'Não é possível mudar os participantes do pedido de amizade.';
  end if;
  if old.status = 'pending' and new.status in ('accepted', 'rejected') then
    if auth.uid() is not null and auth.uid() <> old.addressee_id
       and coalesce(current_setting('app.demo_auto', true), '') <> 'on' then
      raise exception 'Só quem recebeu o pedido pode aceitar ou recusar.';
    end if;
  elsif new.status <> old.status then
    raise exception 'Mudança de status de amizade não permitida.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_validate_friendship_update on public.friendships;
create trigger trg_validate_friendship_update
  before update on public.friendships
  for each row execute function public.validate_friendship_update();

-- Ao bloquear: desfaz amizade/pedido entre os dois. Os álbuns um do
-- outro somem pelo RLS (is_blocked_between).
create or replace function public.apply_user_block()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.friendships
  where (requester_id = new.blocker_id and addressee_id = new.blocked_id)
     or (requester_id = new.blocked_id and addressee_id = new.blocker_id);
  return new;
end;
$$;

drop trigger if exists trg_apply_user_block on public.user_blocks;
create trigger trg_apply_user_block
  after insert on public.user_blocks
  for each row execute function public.apply_user_block();

-- ---------------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- Regra central: TODO ÁLBUM É PÚBLICO para os usuários logados —
-- qualquer pessoa ouve as músicas e pode curtir o álbum e as faixas,
-- sem pedido de acesso. Só some para quem está bloqueado com o dono.
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.galleries enable row level security;
alter table public.photos enable row level security;
alter table public.photo_reactions enable row level security;
alter table public.messages enable row level security;
alter table public.friendships enable row level security;
alter table public.user_blocks enable row level security;
alter table public.shares enable row level security;
alter table public.communities enable row level security;
alter table public.community_members enable row level security;

-- COMMUNITIES: qualquer usuário logado vê as comunidades; cada um só
-- cria/edita/apaga as que criou (o tema é texto livre, escolhido por ele).
drop policy if exists "communities_select_authenticated" on public.communities;
create policy "communities_select_authenticated" on public.communities
  for select to authenticated using (true);

drop policy if exists "communities_insert_own" on public.communities;
create policy "communities_insert_own" on public.communities
  for insert to authenticated with check (creator_id = auth.uid());

drop policy if exists "communities_update_own" on public.communities;
create policy "communities_update_own" on public.communities
  for update to authenticated using (creator_id = auth.uid()) with check (creator_id = auth.uid());

drop policy if exists "communities_delete_own" on public.communities;
create policy "communities_delete_own" on public.communities
  for delete to authenticated using (creator_id = auth.uid());

-- COMMUNITY_MEMBERS: qualquer usuário logado vê os membros; cada um só
-- entra (insert) ou sai (delete) por conta própria — sem aprovação.
drop policy if exists "members_select_authenticated" on public.community_members;
create policy "members_select_authenticated" on public.community_members
  for select to authenticated using (true);

drop policy if exists "members_insert_own" on public.community_members;
create policy "members_insert_own" on public.community_members
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (select 1 from public.communities c where c.id = community_id)
  );

drop policy if exists "members_delete_own" on public.community_members;
create policy "members_delete_own" on public.community_members
  for delete to authenticated using (user_id = auth.uid());

-- PROFILES: qualquer usuário logado vê perfis (foto + descrição são públicas
-- dentro da rede, como numa rede social); cada um só edita o seu.
-- O E-MAIL NÃO APARECE PARA NINGUÉM: a coluna `email` existe no banco
-- só para o login (o trigger handle_new_user a preenche a partir do
-- auth.users), mas o app nunca a pede — todas as consultas usam só as
-- colunas públicas (id, display_name, bio, avatar_url, created_at) — e os GRANTs por coluna no fim deste arquivo não liberam
-- a leitura de email, is_demo nem username para
-- anon/authenticated, então nem uma chamada direta à API devolve o
-- e-mail de outro usuário nem revela quais perfis são de demonstração.
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- GALLERIES (álbuns): públicos — qualquer usuário logado vê todos,
-- menos os de quem está bloqueado com ele.
drop policy if exists "galleries_select_owner_or_approved" on public.galleries;
drop policy if exists "galleries_select_if_requested" on public.galleries;
drop policy if exists "galleries_select_public" on public.galleries;
create policy "galleries_select_public" on public.galleries
  for select to authenticated using (
    not public.is_blocked_between(auth.uid(), owner_id)
  );

drop policy if exists "galleries_insert_own" on public.galleries;
create policy "galleries_insert_own" on public.galleries
  for insert to authenticated with check (
    owner_id = auth.uid()
    -- Galeria pessoal (community_id null): qualquer dono. Galeria dentro
    -- de uma comunidade: só quem é MEMBRO dela pode criar.
    and (
      community_id is null
      or exists (
        select 1 from public.community_members cm
        where cm.community_id = galleries.community_id
          and cm.user_id = auth.uid()
      )
    )
  );

drop policy if exists "galleries_update_own" on public.galleries;
create policy "galleries_update_own" on public.galleries
  for update to authenticated using (owner_id = auth.uid()) with check (
    owner_id = auth.uid()
    and (
      community_id is null
      or exists (
        select 1 from public.community_members cm
        where cm.community_id = galleries.community_id
          and cm.user_id = auth.uid()
      )
    )
  );

drop policy if exists "galleries_delete_own" on public.galleries;
create policy "galleries_delete_own" on public.galleries
  for delete to authenticated using (owner_id = auth.uid());

-- PHOTOS (faixas): públicas como o álbum — qualquer usuário logado
-- ouve, menos quem está bloqueado com o dono.
drop policy if exists "photos_select_owner_or_approved" on public.photos;
drop policy if exists "photos_select_public" on public.photos;
create policy "photos_select_public" on public.photos
  for select to authenticated using (
    not public.is_blocked_between(auth.uid(), owner_id)
  );

drop policy if exists "photos_insert_gallery_owner" on public.photos;
create policy "photos_insert_gallery_owner" on public.photos
  for insert to authenticated with check (
    owner_id = auth.uid()
    and exists (select 1 from public.galleries g where g.id = gallery_id and g.owner_id = auth.uid())
  );

-- Atualizar a própria faixa (ex.: mudar a ordem arrastando).
drop policy if exists "photos_update_own" on public.photos;
create policy "photos_update_own" on public.photos
  for update to authenticated using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "photos_delete_own" on public.photos;
create policy "photos_delete_own" on public.photos
  for delete to authenticated using (owner_id = auth.uid());

-- PHOTO_REACTIONS (curtida da música): qualquer usuário logado vê as
-- curtidas; cada um só cria a PRÓPRIA, e não em música de quem está
-- bloqueado com ele. Visitantes por link (sem login) não curtem.
drop policy if exists "reactions_select_if_can_view_photo" on public.photo_reactions;
drop policy if exists "reactions_select_authenticated" on public.photo_reactions;
create policy "reactions_select_authenticated" on public.photo_reactions
  for select to authenticated using (true);

drop policy if exists "reactions_insert_own_if_can_view" on public.photo_reactions;
drop policy if exists "reactions_insert_own" on public.photo_reactions;
create policy "reactions_insert_own" on public.photo_reactions
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.photos ph
      where ph.id = photo_reactions.photo_id
        and not public.is_blocked_between(auth.uid(), ph.owner_id)
    )
  );

drop policy if exists "reactions_update_own" on public.photo_reactions;
create policy "reactions_update_own" on public.photo_reactions
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Remover a própria reação (tocar de novo no mesmo emoji).
drop policy if exists "reactions_delete_own" on public.photo_reactions;
create policy "reactions_delete_own" on public.photo_reactions
  for delete to authenticated using (user_id = auth.uid());

-- FRIENDSHIPS: só os dois participantes veem o pedido/amizade; só quem
-- envia cria (pending, e sem bloqueio entre os dois); quem recebeu
-- aceita/recusa (trigger valida); qualquer um dos dois pode apagar
-- (cancelar pedido, desfazer amizade ou limpar um pedido recusado).
drop policy if exists "friendships_select_participants" on public.friendships;
create policy "friendships_select_participants" on public.friendships
  for select to authenticated using (
    requester_id = auth.uid() or addressee_id = auth.uid()
  );

drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester" on public.friendships
  for insert to authenticated with check (
    requester_id = auth.uid()
    and addressee_id <> auth.uid()
    and status = 'pending'
    and exists (select 1 from public.profiles p where p.id = addressee_id)
    and not public.is_blocked_between(auth.uid(), addressee_id)
  );

drop policy if exists "friendships_update_participants" on public.friendships;
create policy "friendships_update_participants" on public.friendships
  for update to authenticated using (
    requester_id = auth.uid() or addressee_id = auth.uid()
  ) with check (
    requester_id = auth.uid() or addressee_id = auth.uid()
  );

drop policy if exists "friendships_delete_participants" on public.friendships;
create policy "friendships_delete_participants" on public.friendships
  for delete to authenticated using (
    requester_id = auth.uid() or addressee_id = auth.uid()
  );

-- USER_BLOCKS: só quem bloqueou vê, cria e desfaz os próprios bloqueios.
-- Quem foi bloqueado não vê que foi bloqueado.
drop policy if exists "blocks_select_own" on public.user_blocks;
create policy "blocks_select_own" on public.user_blocks
  for select to authenticated using (blocker_id = auth.uid());

drop policy if exists "blocks_insert_own" on public.user_blocks;
create policy "blocks_insert_own" on public.user_blocks
  for insert to authenticated with check (
    blocker_id = auth.uid()
    and blocked_id <> auth.uid()
    and exists (select 1 from public.profiles p where p.id = blocked_id)
  );

drop policy if exists "blocks_delete_own" on public.user_blocks;
create policy "blocks_delete_own" on public.user_blocks
  for delete to authenticated using (blocker_id = auth.uid());

-- MESSAGES (chat): só entre AMIGOS e sem bloqueio. Só os dois
-- participantes veem as mensagens (e só enquanto forem amigos — desfazer
-- a amizade ou bloquear esconde o histórico); só o remetente envia, e
-- só para um amigo; só o destinatário marca como lida. Não há edição
-- nem exclusão de mensagens pelo app.
drop policy if exists "messages_select_participants" on public.messages;
create policy "messages_select_participants" on public.messages
  for select to authenticated using (
    (sender_id = auth.uid() or receiver_id = auth.uid())
    and public.are_friends(sender_id, receiver_id)
    and not public.is_blocked_between(sender_id, receiver_id)
  );

drop policy if exists "messages_insert_sender" on public.messages;
create policy "messages_insert_sender" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and receiver_id <> auth.uid()
    and public.are_friends(auth.uid(), receiver_id)
    and not public.is_blocked_between(auth.uid(), receiver_id)
  );

drop policy if exists "messages_update_receiver_mark_read" on public.messages;
create policy "messages_update_receiver_mark_read" on public.messages
  for update to authenticated using (
    receiver_id = auth.uid()
    and public.are_friends(sender_id, receiver_id)
  ) with check (receiver_id = auth.uid());

-- SHARES: só o dono vê/cria/apaga os links dos próprios álbuns.
-- O link deixa quem não tem conta ouvir o álbum (ver função
-- get_shared_gallery abaixo); por isso não há policy de select para anon.
drop policy if exists "shares_select_own" on public.shares;
create policy "shares_select_own" on public.shares
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists "shares_insert_own" on public.shares;
create policy "shares_insert_own" on public.shares
  for insert to authenticated with check (
    owner_id = auth.uid()
    and exists (select 1 from public.galleries g where g.id = gallery_id and g.owner_id = auth.uid())
  );

drop policy if exists "shares_delete_own" on public.shares;
create policy "shares_delete_own" on public.shares
  for delete to authenticated using (owner_id = auth.uid());

-- ---------------------------------------------------------------------------
-- FUNÇÕES RPC (SECURITY DEFINER — contornam o RLS de forma controlada)
--
-- 1) discover_galleries(): lista os álbuns PÚBLICOS de OUTROS usuários
--    para a aba Descobrir, com dono (nome/foto/bio) e comunidade,
--    escondendo os de quem está bloqueado com o usuário logado.
-- 2) get_shared_gallery(p_token, p_password_hash): valida um link de
--    compartilhamento (token, senha e prazo) e devolve álbum + faixas
--    para quem não tem conta.
-- ---------------------------------------------------------------------------

-- O retorno NÃO inclui nenhuma marca de perfil de demonstração: para os
-- outros usuários, um perfil demo aparece como um perfil normal. O DROP
-- é necessário porque o CREATE OR REPLACE não consegue mudar o tipo de
-- retorno de uma função que já existe no banco.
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

-- Pedidos de AMIZADE para perfis de demonstração são aceitos
-- automaticamente depois do mesmo atraso (padrão: 3 minutos), para a
-- pessoa conseguir testar o chat com o perfil demo. Pedidos para
-- usuários reais nunca são aceitos por aqui.
create or replace function public.accept_demo_friend_requests(p_delay_minutes integer default 3)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  perform set_config('app.demo_auto', 'on', true);
  update public.friendships f
  set status = 'accepted', updated_at = now()
  from public.profiles p
  where p.id = f.addressee_id
    and p.is_demo = true
    and f.status = 'pending'
    and f.created_at <= now() - make_interval(mins => greatest(p_delay_minutes, 0))
    and not public.is_blocked_between(f.requester_id, f.addressee_id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.accept_demo_friend_requests(integer) from public;
grant execute on function public.accept_demo_friend_requests(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- MENSAGEM DE BOAS-VINDAS DA DÉBORA (PERFIL DE DEMONSTRAÇÃO)
-- send_debora_welcome_message(): a Débora (perfil demo) envia UMA mensagem
-- de boas-vindas/teste para o primeiro usuário REAL que já criou um
-- álbum (o criador do álbum mais antigo). A mensagem é neutra, de
-- boas-vindas ao site e convite para testar o chat e pedir acesso à
-- álbum de teste dela — não é mensagem de flerte nem sensual.
-- A função só envia se ainda não existir nenhuma mensagem da Débora para
-- esse usuário, então nunca duplica (nem se for chamada várias vezes).
-- Se não houver nenhum usuário real com álbum, não envia nada.
-- A função é SECURITY DEFINER porque o RLS só permite enviar mensagem em
-- nome próprio — e aqui quem "envia" é a Débora, não o usuário logado.
-- Quando é disparada: o app chama esta função ao abrir e a cada 60 s
-- (ver src/lib/demo.ts e src/App.tsx), junto com as outras automações
-- de demonstração; o seed (scripts/seed-demo-users.mjs) também tenta
-- enviar na hora, se já houver um usuário real com galeria. Ou seja, a
-- mensagem chega na primeira verificação depois que a primeira galeria
-- real existe, com o app aberto. Opcionalmente, dá para agendar com
-- pg_cron (ver comentário abaixo).
-- ---------------------------------------------------------------------------

create or replace function public.send_debora_welcome_message()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_debora uuid;
  v_user uuid;
begin
  select id into v_debora from public.profiles
  where email = 'debora.demo@escuta-autoral.demo' and is_demo = true;
  if v_debora is null then
    return 0;
  end if;

  -- Primeiro usuário real que já criou uma galeria (galeria mais antiga).
  select g.owner_id into v_user
  from public.galleries g
  join public.profiles p on p.id = g.owner_id
  where p.is_demo = false
  order by g.created_at asc
  limit 1;
  if v_user is null then
    return 0;
  end if;

  if exists (
    select 1 from public.messages m
    where m.sender_id = v_debora and m.receiver_id = v_user
  ) then
    return 0;
  end if;

  if public.is_blocked_between(v_debora, v_user) then
    return 0;
  end if;

  -- O chat só funciona entre amigos: a Débora já chega como amiga
  -- aceita, para a mensagem de boas-vindas aparecer na conversa.
  perform set_config('app.demo_auto', 'on', true);
  insert into public.friendships (requester_id, addressee_id, status)
  values (v_debora, v_user, 'accepted')
  on conflict do nothing;
  update public.friendships
  set status = 'accepted', updated_at = now()
  where status = 'pending'
    and ((requester_id = v_debora and addressee_id = v_user)
      or (requester_id = v_user and addressee_id = v_debora));

  insert into public.messages (sender_id, receiver_id, body)
  values (
    v_debora,
    v_user,
    'Oi! Sou a Débora, bem-vindo(a) à Escuta Autoral! Criei um álbum de teste com algumas músicas — se quiser, ouça e veja como o player funciona — e curta o álbum se gostar. E pode me chamar por aqui no chat sempre que quiser testar uma conversa. 🙂'
  );
  return 1;
end;
$$;

revoke all on function public.send_debora_welcome_message() from public;
grant execute on function public.send_debora_welcome_message() to authenticated;

-- Opcional, com pg_cron (só se habilitado no seu projeto; se der erro,
-- ignore — o mecanismo do app, acima, cobre o funcionamento):
--   create extension if not exists pg_cron;
--   select cron.schedule(
--     'send-debora-welcome-message',
--     '* * * * *',
--     $$select public.send_debora_welcome_message()$$
--   );
-- Para remover o agendamento:
--   select cron.unschedule('send-debora-welcome-message');

-- ---------------------------------------------------------------------------
-- MODERAÇÃO — DENÚNCIA E REVISÃO TRANSPARENTE
-- Os álbuns são públicos para todos os usuários logados, inclusive o
-- admin. A moderação em si só age sobre álbuns DENUNCIADOS:
--   1) ver a FILA de denúncias (tabela reports);
--   2) REVISAR um álbum denunciado pela função review_gallery() — só
--      funciona se a denúncia estiver aberta e REGISTRA a revisão em
--      moderation_log;
--   3) decidir: MANTER o álbum (dismiss), REMOVER o álbum, ou REMOVER
--      UMA música dele — sempre via RPC, que registra a ação no log.
-- Cada revisão e cada decisão fica registrada em moderation_log,
-- visível para o admin na aba Moderação.
-- ---------------------------------------------------------------------------

-- Uma denúncia por usuário por galeria (unique em gallery_id + reporter_id).
-- gallery_title é copiado na hora da denúncia para a fila continuar
-- legível mesmo depois que a galeria for removida (nesse caso gallery_id
-- fica null por causa do on delete set null).
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid references public.galleries (id) on delete set null,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  photo_id uuid references public.photos (id) on delete set null,
  gallery_title text not null default '',
  reason text not null
    check (reason in ('direitos autorais', 'conteúdo impróprio', 'spam', 'outro')),
  comment text not null default '',
  -- status: open | dismissed | removed_gallery | removed_photo
  status text not null default 'open'
    check (status in ('open', 'dismissed', 'removed_gallery', 'removed_photo')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gallery_id, reporter_id)
);

create index if not exists idx_reports_gallery on public.reports (gallery_id);
create index if not exists idx_reports_reporter on public.reports (reporter_id);
create index if not exists idx_reports_status on public.reports (status);

-- Registro de TUDO que o admin faz na moderação: cada revisão de galeria
-- denunciada e cada decisão (manter, remover galeria, remover foto).
-- gallery_id e report_id ficam null se a galeria/denúncia for apagada;
-- o campo detail guarda o título da galeria para o registro continuar
-- legível. Ninguém insere aqui diretamente: só as funções RPC abaixo.
create table if not exists public.moderation_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles (id) on delete cascade,
  gallery_id uuid references public.galleries (id) on delete set null,
  report_id uuid references public.reports (id) on delete set null,
  action text not null
    check (action in ('review', 'dismiss', 'remove_gallery', 'remove_photo')),
  detail text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_moderation_log_admin
  on public.moderation_log (admin_id, created_at);

-- Helper: o usuário logado é admin? SECURITY DEFINER para ler is_admin
-- sem passar pelo RLS (as policies abaixo usam esta função).
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Helper: o álbum pertence mesmo a este dono? Usado na denúncia para
-- conferir o dono informado. Só devolve true/false.
create or replace function public.gallery_owned_by(p_gallery_id uuid, p_owner_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.galleries g
    where g.id = p_gallery_id and g.owner_id = p_owner_id
  );
$$;

revoke all on function public.gallery_owned_by(uuid, uuid) from public;
grant execute on function public.gallery_owned_by(uuid, uuid) to authenticated;

-- Helper: a foto pertence mesmo a esta galeria? Mesmo motivo acima, para
-- a denúncia de uma foto específica.
create or replace function public.photo_belongs_to_gallery(p_photo_id uuid, p_gallery_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.photos ph
    where ph.id = p_photo_id and ph.gallery_id = p_gallery_id
  );
$$;

revoke all on function public.photo_belongs_to_gallery(uuid, uuid) from public;
grant execute on function public.photo_belongs_to_gallery(uuid, uuid) to authenticated;

alter table public.reports enable row level security;
alter table public.moderation_log enable row level security;

-- REPORTS: quem denunciou e o dono da galeria veem a denúncia; o admin
-- vê todas. Ninguém mais vê nenhuma denúncia.
drop policy if exists "reports_select_participants_or_admin" on public.reports;
create policy "reports_select_participants_or_admin" on public.reports
  for select to authenticated using (
    reporter_id = auth.uid()
    or owner_id = auth.uid()
    or public.is_admin()
  );

-- Denunciar: qualquer usuário logado pode denunciar uma galeria DE OUTRA
-- pessoa (nunca a própria), informando motivo e comentário opcional. A
-- foto denunciada, se houver, tem que ser da galeria denunciada.
drop policy if exists "reports_insert_reporter" on public.reports;
create policy "reports_insert_reporter" on public.reports
  for insert to authenticated with check (
    reporter_id = auth.uid()
    and owner_id <> auth.uid()
    and public.gallery_owned_by(gallery_id, owner_id)
    and (photo_id is null or public.photo_belongs_to_gallery(photo_id, gallery_id))
  );

-- O status da denúncia SÓ muda pelas funções RPC de moderação abaixo
-- (não há policy de update: update direto é negado para todo mundo).
-- Apagar denúncia diretamente também é negado (só some em cascata se o
-- denunciante for apagado).

-- MODERATION_LOG: só o admin vê o registro. Ninguém insere, atualiza ou
-- apaga diretamente — só as funções RPC abaixo inserem (SECURITY DEFINER).
drop policy if exists "moderation_log_select_admin" on public.moderation_log;
create policy "moderation_log_select_admin" on public.moderation_log
  for select to authenticated using (public.is_admin());

-- review_gallery(p_report_id): o admin abre UMA galeria denunciada para
-- revisar. Só funciona se a denúncia existir e estiver aberta ('open').
-- ANTES de devolver qualquer foto, a função REGISTRA o acesso em
-- moderation_log (action 'review'). É a ÚNICA forma de um admin ver
-- fotos de uma galeria sem access_request aprovado — e só vale para a
-- galeria daquela denúncia, naquela hora. Revisar NÃO aprova acesso: o
-- admin continua sem ver a galeria depois, a não ser por outra denúncia
-- aberta (que gera outro registro no log).
create or replace function public.review_gallery(p_report_id uuid)
returns table (
  gallery_id uuid,
  title text,
  description text,
  owner_id uuid,
  owner_name text,
  photo_id uuid,
  storage_path text,
  caption text,
  media_type text,
  duration_seconds integer,
  photo_created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report public.reports%rowtype;
  v_owner_name text;
begin
  if not public.is_admin() then
    raise exception 'só o administrador pode revisar denúncias';
  end if;

  select * into v_report from public.reports where id = p_report_id;
  if v_report.id is null then
    raise exception 'denúncia não encontrada';
  end if;
  if v_report.status <> 'open' then
    raise exception 'esta denúncia já foi resolvida';
  end if;

  select coalesce(nullif(p.display_name, ''), 'Usuário') into v_owner_name
  from public.profiles p where p.id = v_report.owner_id;

  -- REGISTRA o acesso ANTES de devolver qualquer foto.
  insert into public.moderation_log (admin_id, gallery_id, report_id, action, detail)
  values (auth.uid(), v_report.gallery_id, v_report.id, 'review', v_report.gallery_title);

  return query
  select
    g.id, g.title, g.description, g.owner_id, v_owner_name,
    ph.id, ph.storage_path, ph.caption, ph.media_type, ph.duration_seconds, ph.created_at
  from public.galleries g
  left join public.photos ph on ph.gallery_id = g.id
  where g.id = v_report.gallery_id
  order by ph.created_at asc;
end;
$$;

revoke all on function public.review_gallery(uuid) from public;
grant execute on function public.review_gallery(uuid) to authenticated;

-- moderate_dismiss_report(p_report_id): o admin MANTÉM a galeria e
-- arquiva a denúncia (status 'dismissed'). Registra no log.
create or replace function public.moderate_dismiss_report(p_report_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report public.reports%rowtype;
begin
  if not public.is_admin() then
    raise exception 'só o administrador pode moderar';
  end if;
  select * into v_report from public.reports where id = p_report_id;
  if v_report.id is null then
    raise exception 'denúncia não encontrada';
  end if;
  if v_report.status <> 'open' then
    raise exception 'esta denúncia já foi resolvida';
  end if;

  update public.reports
  set status = 'dismissed', updated_at = now()
  where id = p_report_id;

  insert into public.moderation_log (admin_id, gallery_id, report_id, action, detail)
  values (auth.uid(), v_report.gallery_id, v_report.id, 'dismiss', v_report.gallery_title);
  return true;
end;
$$;

revoke all on function public.moderate_dismiss_report(uuid) from public;
grant execute on function public.moderate_dismiss_report(uuid) to authenticated;

-- moderate_remove_gallery(p_report_id): o admin REMOVE a galeria
-- denunciada (apaga galeria, fotos, links e pedidos em cascata).
-- A denúncia continua na fila como resolvida (status 'removed_gallery',
-- com o título guardado), porque reports.gallery_id é on delete set null.
-- Registra no log ANTES de apagar.
create or replace function public.moderate_remove_gallery(p_report_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report public.reports%rowtype;
begin
  if not public.is_admin() then
    raise exception 'só o administrador pode moderar';
  end if;
  select * into v_report from public.reports where id = p_report_id;
  if v_report.id is null then
    raise exception 'denúncia não encontrada';
  end if;
  if v_report.status <> 'open' then
    raise exception 'esta denúncia já foi resolvida';
  end if;

  update public.reports
  set status = 'removed_gallery', updated_at = now()
  where id = p_report_id;

  insert into public.moderation_log (admin_id, gallery_id, report_id, action, detail)
  values (auth.uid(), v_report.gallery_id, v_report.id, 'remove_gallery', v_report.gallery_title);

  delete from public.galleries where id = v_report.gallery_id;
  return true;
end;
$$;

revoke all on function public.moderate_remove_gallery(uuid) from public;
grant execute on function public.moderate_remove_gallery(uuid) to authenticated;

-- moderate_remove_photo(p_report_id, p_photo_id): o admin REMOVE UMA
-- foto ou vídeo da galeria denunciada (a foto tem que ser da galeria da
-- denúncia). A denúncia fica resolvida como 'removed_photo'. Registra
-- no log com a legenda da foto removida.
create or replace function public.moderate_remove_photo(p_report_id uuid, p_photo_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report public.reports%rowtype;
  v_photo public.photos%rowtype;
begin
  if not public.is_admin() then
    raise exception 'só o administrador pode moderar';
  end if;
  select * into v_report from public.reports where id = p_report_id;
  if v_report.id is null then
    raise exception 'denúncia não encontrada';
  end if;
  if v_report.status <> 'open' then
    raise exception 'esta denúncia já foi resolvida';
  end if;

  select * into v_photo from public.photos where id = p_photo_id;
  if v_photo.id is null or v_photo.gallery_id <> v_report.gallery_id then
    raise exception 'foto não pertence à galeria denunciada';
  end if;

  update public.reports
  set status = 'removed_photo', updated_at = now()
  where id = p_report_id;

  insert into public.moderation_log (admin_id, gallery_id, report_id, action, detail)
  values (auth.uid(), v_report.gallery_id, v_report.id, 'remove_photo', v_report.gallery_title || ' — ' || coalesce(nullif(v_photo.caption, ''), 'foto sem legenda'));

  delete from public.photos where id = p_photo_id;
  return true;
end;
$$;

revoke all on function public.moderate_remove_photo(uuid, uuid) from public;
grant execute on function public.moderate_remove_photo(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- PERFIS DE DEMONSTRAÇÃO — PÁGINA SÓ DO ADMINISTRADOR
-- A aba "Perfis demo" (só o admin vê) cria perfis de demonstração só com
-- o nome, sem e-mail e senha para digitar, e entra neles pelo nome de
-- usuário interno (profiles.username). Quem faz o trabalho é a Edge
-- Function supabase/functions/admin-demo-profiles, que roda no servidor
-- do Supabase com a chave service_role (nunca no navegador) e confere,
-- em toda chamada, que quem chamou tem is_admin = true.
--
-- Limites que a função mantém:
--   * só cria perfil com is_demo = true e is_admin = false;
--   * só entra em perfil com is_demo = true e is_admin = false — se o
--     nome de usuário for de uma pessoa real, ela recusa. Não é um
--     atalho para entrar na conta de usuários de verdade;
--   * para os outros usuários, o perfil demo aparece como um perfil
--     normal: sem selo, sem aviso, sem username público e sem a marca
--     is_demo nas consultas (ver GRANTS por coluna no fim do arquivo);
--   * cada criação, entrada e exclusão fica registrada em
--     admin_demo_log, visível só para o administrador.
-- ---------------------------------------------------------------------------

create table if not exists public.admin_demo_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles (id) on delete cascade,
  -- Fica null se o perfil demo for excluído; demo_username guarda qual era.
  demo_profile_id uuid references public.profiles (id) on delete set null,
  demo_username text not null default '',
  demo_display_name text not null default '',
  action text not null
    check (action in ('create', 'enter', 'delete')),
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_demo_log_admin
  on public.admin_demo_log (admin_id, created_at);

alter table public.admin_demo_log enable row level security;

-- Só o administrador vê o registro. Ninguém insere, atualiza ou apaga
-- diretamente pelo app — só a Edge Function insere (service_role).
drop policy if exists "admin_demo_log_select_admin" on public.admin_demo_log;
create policy "admin_demo_log_select_admin" on public.admin_demo_log
  for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- STORAGE
-- Buckets: 'avatars' (público — foto de perfil aparece para todos na rede)
--          'album-tracks' (público no Storage; a privacidade é feita
--          pelo RLS do banco + caminhos com UUID — ver limitação no fim).
--          Guarda fotos E vídeos das galerias (vídeos: MP4/WebM, até 50 MB).
-- Caminhos: avatars/{user_id}/avatar.<ext>
--           album-tracks/{owner_id}/{gallery_id}/{uuid}-{nome}
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('album-tracks', 'album-tracks', true)
on conflict (id) do nothing;

-- AVATARS: leitura pública; upload/atualização/remoção só na própria pasta.
drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects
  for select to public using (bucket_id = 'avatars');

drop policy if exists "avatars_upload_own" on storage.objects;
create policy "avatars_upload_own" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own" on storage.objects
  for update to authenticated using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  ) with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_delete_own" on storage.objects
  for delete to authenticated using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- GALLERY-PHOTOS: upload/remoção só pelo dono (1º segmento do caminho
-- é o owner_id); leitura pública do arquivo em si.
-- A galeria é o 2º segmento do caminho: {owner_id}/{gallery_id}/arquivo.
drop policy if exists "gallery_photos_public_read" on storage.objects;
create policy "gallery_photos_public_read" on storage.objects
  for select to public using (bucket_id = 'album-tracks');

drop policy if exists "gallery_photos_upload_own" on storage.objects;
create policy "gallery_photos_upload_own" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'album-tracks'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "gallery_photos_delete_own" on storage.objects;
create policy "gallery_photos_delete_own" on storage.objects
  for delete to authenticated using (
    bucket_id = 'album-tracks'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- LIMITAÇÃO HONESTA DO STORAGE: o Storage do Supabase não consegue
-- aplicar, por arquivo, a mesma regra do RLS (“só dono e aprovados”) e ao
-- mesmo tempo permitir links de compartilhamento para visitantes sem login.
-- Por isso o bucket é público e a privacidade é garantida em duas camadas:
--   1) o BANCO (RLS + funções RPC) esconde a existência das galerias e
--      fotos: sem acesso aprovado (ou link válido) o app nem mostra que
--      a galeria existe, nem devolve os storage_paths;
--   2) os caminhos dos arquivos contêm UUIDs aleatórios
--      ({owner_id}/{gallery_id}/{uuid}-{nome}), impossíveis de adivinhar.
-- O que isso NÃO garante: quem obtiver a URL direta de um arquivo (por
-- exemplo, porque alguém com acesso a compartilhou) consegue abrir aquela
-- foto específica sem login. O link de compartilhamento válido expõe as
-- fotos daquela galeria a quem tiver o link (e a senha, se houver);
-- revogar = apagar o share na aba da galeria. Para sigilo absoluto por
-- arquivo seria necessário um backend próprio com URLs assinadas de
-- curta duração — fora do escopo deste projeto sem servidor.

-- ---------------------------------------------------------------------------
-- GRANTS — PERMISSÃO DE ACESSO ÀS TABELAS (RLS CONTINUA VALENDO)
-- O RLS sozinho não basta: sem GRANT, o papel authenticated nem chega a
-- avaliar a policy e o Postgres devolve "permission denied for table ..."
-- (código 42501). Isso aparecia ao criar galeria, porque a policy de
-- galleries consulta community_members. Os GRANTs abaixo liberam o acesso
-- em nível de tabela; o RLS continua restringindo QUEM vê o quê.
-- A tabela profiles é a exceção: o acesso é POR COLUNA (ver abaixo),
-- porque ela guarda dados que nunca podem aparecer para os outros
-- usuários — e-mail, data de nascimento, a marca de perfil de
-- demonstração (is_demo) e o nome de usuário interno dos demos.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.galleries, public.photos, public.photo_reactions, public.messages, public.shares, public.communities, public.community_members, public.reports, public.moderation_log, public.friendships, public.user_blocks to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- A chave do servidor (service_role / secret key) ignora o RLS, mas o
-- Postgres ainda exige GRANT nas tabelas para ela trabalhar pela API.
-- Quem usa essa chave é só código no servidor: a Edge Function
-- admin-demo-profiles (página Perfis demo) e o script de seed rodado no
-- computador do administrador. Ela nunca vai para o navegador.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.profiles, public.galleries, public.photos, public.photo_reactions, public.messages, public.shares, public.communities, public.community_members, public.reports, public.moderation_log, public.admin_demo_log, public.friendships, public.user_blocks to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Registro de criação/entrada/exclusão de perfis demo: só leitura, e o
-- RLS ainda restringe a leitura ao administrador. Quem insere é só a
-- Edge Function admin-demo-profiles (service_role, no servidor).
grant select on public.admin_demo_log to authenticated;

-- ---------------------------------------------------------------------------
-- PROFILES POR COLUNA — O QUE NUNCA APARECE PARA OS OUTROS USUÁRIOS
-- Atenção a um detalhe do Postgres: se existir um GRANT de SELECT na
-- tabela inteira, um REVOKE de uma coluna NÃO tira o acesso àquela
-- coluna. Por isso aqui primeiro se revoga tudo em profiles e depois se
-- libera só coluna por coluna:
--   * SELECT: só o perfil público (id, nome, foto, descrição e data
--     de criação). Ficam de fora email, is_demo, is_admin
--     e username — nenhum usuário consegue ler o
--     e-mail de outro, nem descobrir quais perfis são de demonstração,
--     nem o nome de usuário interno dos demos, nem por chamada direta
--     à API.
--   * INSERT: só os campos do cadastro/auto-cura do próprio perfil.
--     Ninguém consegue se cadastrar já como is_admin ou is_demo, nem
--     escolher um username interno.
--   * UPDATE: só nome, descrição e foto do próprio perfil. Ninguém consegue se promover a
--     administrador, virar perfil demo ou trocar o username interno.
--   * DELETE: nenhum pelo app.
-- O trigger handle_new_user (SECURITY DEFINER), o seed e a Edge Function
-- admin-demo-profiles (service_role) não são afetados, porque não usam
-- os papéis anon/authenticated. Rode este schema.sql novamente para
-- aplicar em bancos que já existem.
-- ---------------------------------------------------------------------------
revoke select, insert, update, delete on public.profiles from anon, authenticated;
grant select (id, display_name, bio, city, account_type, venue_type, neighborhood, capacity, styles, whatsapp, instagram, contact_email, available_for_shows, format, repertoire, avatar_url, created_at)
  on public.profiles to authenticated;
grant insert (id, email, display_name, bio, city, account_type, avatar_url, created_at, updated_at)
  on public.profiles to authenticated;
grant update (display_name, bio, city, account_type, venue_type, neighborhood, capacity, styles, whatsapp, instagram, contact_email, available_for_shows, format, repertoire, avatar_url, updated_at)
  on public.profiles to authenticated;

-- ============================================================
-- Escuta Autoral — Feed (tipo Twitter)
-- Rode este arquivo inteiro no SQL Editor do Supabase.
-- Pode rodar mais de uma vez sem apagar nada.
--
-- O feed mostra para todos os usuários logados:
--   * posts escritos pelas pessoas (texto, foto ou link);
--   * aviso automático quando alguém cria uma galeria (álbum) nova;
--   * aviso automático quando um novo usuário entra.
-- Notícias da semana e atualizações da agenda entram pelo arquivo
-- public/feed-anuncios.json do site (atualizado pela tarefa
-- semanal de notícias e eventos) e aparecem misturadas no mesmo feed.
-- ============================================================

create table if not exists public.feed_posts (
  id uuid primary key default gen_random_uuid(),
  -- Autor do post. Nos avisos automáticos é a pessoa do aviso
  -- (quem criou a galeria / quem acabou de entrar).
  author_id uuid references public.profiles (id) on delete cascade,
  kind text not null default 'post'
    check (kind in ('post', 'gallery', 'user', 'youtube')),
  body text not null default '',
  image_url text,
  link_url text,
  gallery_id uuid references public.galleries (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (char_length(body) <= 1000)
);

create index if not exists feed_posts_created_idx
  on public.feed_posts (created_at desc);

alter table public.feed_posts enable row level security;

grant select, insert, delete on public.feed_posts to authenticated;
grant all on public.feed_posts to service_role;

-- Todos os usuários logados veem o feed, menos posts de quem está
-- bloqueado (nos dois sentidos), igual ao resto do site.
drop policy if exists "feed_select" on public.feed_posts;
create policy "feed_select" on public.feed_posts
  for select to authenticated using (
    author_id is null
    or author_id = auth.uid()
    or not public.is_blocked_between(auth.uid(), author_id)
  );

-- Só dá para postar como você mesmo e só posts comuns:
-- os avisos automáticos são criados pelos triggers abaixo.
drop policy if exists "feed_insert_own" on public.feed_posts;
create policy "feed_insert_own" on public.feed_posts
  for insert to authenticated with check (
    kind = 'post' and author_id = auth.uid()
  );

-- Apagar: o autor apaga o próprio post; o administrador apaga
-- qualquer post (moderação do feed).
drop policy if exists "feed_delete_own_or_admin" on public.feed_posts;
create policy "feed_delete_own_or_admin" on public.feed_posts
  for delete to authenticated using (
    author_id = auth.uid() or public.is_admin()
  );

-- Aviso automático: galeria (álbum) nova.
create or replace function public.feed_on_new_gallery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.feed_posts (author_id, kind, body, gallery_id)
  values (new.owner_id, 'gallery', new.title, new.id);
  return new;
end;
$$;

drop trigger if exists feed_new_gallery on public.galleries;
create trigger feed_new_gallery
  after insert on public.galleries
  for each row execute function public.feed_on_new_gallery();

-- Aviso automático: novo usuário.
create or replace function public.feed_on_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.feed_posts (author_id, kind, body)
  values (new.id, 'user', '');
  return new;
end;
$$;

drop trigger if exists feed_new_user on public.profiles;
create trigger feed_new_user
  after insert on public.profiles
  for each row execute function public.feed_on_new_user();

-- Preenche o feed com o que já aconteceu nos últimos 30 dias,
-- para ele não nascer vazio (sem duplicar se rodar de novo).
insert into public.feed_posts (author_id, kind, body, gallery_id, created_at)
select g.owner_id, 'gallery', g.title, g.id, g.created_at
from public.galleries g
where g.created_at > now() - interval '30 days'
  and not exists (
    select 1 from public.feed_posts f
    where f.kind = 'gallery' and f.gallery_id = g.id
  );

insert into public.feed_posts (author_id, kind, body, created_at)
select p.id, 'user', '', p.created_at
from public.profiles p
where p.created_at > now() - interval '30 days'
  and not exists (
    select 1 from public.feed_posts f
    where f.kind = 'user' and f.author_id = p.id
  );

-- ============================================================
-- Escuta Autoral — Curtidas nos posts do Feed
-- Rode este arquivo inteiro no SQL Editor do Supabase.
-- Pode rodar mais de uma vez sem apagar nada.
-- Vale para posts das pessoas, avisos de álbum/usuário novo e
-- também para os anúncios de notícia/agenda do feed.
-- ============================================================

create table if not exists public.feed_likes (
  id uuid primary key default gen_random_uuid(),
  -- Post comum/aviso do banco OU anúncio (notícia/agenda), nunca os dois.
  post_id uuid references public.feed_posts (id) on delete cascade,
  announcement_key text,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (
    (post_id is not null and announcement_key is null)
    or (post_id is null and announcement_key is not null)
  )
);

-- Uma curtida por pessoa em cada post/anúncio.
create unique index if not exists feed_likes_post_user_idx
  on public.feed_likes (post_id, user_id)
  where post_id is not null;
create unique index if not exists feed_likes_announcement_user_idx
  on public.feed_likes (announcement_key, user_id)
  where announcement_key is not null;

alter table public.feed_likes enable row level security;

grant select, insert, delete on public.feed_likes to authenticated;
grant all on public.feed_likes to service_role;

-- Todos os usuários logados veem as curtidas (para a contagem).
drop policy if exists "feed_likes_select" on public.feed_likes;
create policy "feed_likes_select" on public.feed_likes
  for select to authenticated using (true);

-- Curtir só como você mesmo.
drop policy if exists "feed_likes_insert_own" on public.feed_likes;
create policy "feed_likes_insert_own" on public.feed_likes
  for insert to authenticated with check (user_id = auth.uid());

-- Descurtir só a própria curtida.
drop policy if exists "feed_likes_delete_own" on public.feed_likes;
create policy "feed_likes_delete_own" on public.feed_likes
  for delete to authenticated using (user_id = auth.uid());


-- ============================================================
-- Escuta Autoral — Curtidas nos álbuns
-- Além da curtida de cada música (photo_reactions), dá para curtir o
-- álbum inteiro: uma curtida por pessoa por álbum, com contagem e
-- nomes de quem curtiu. O dono é avisado nas notificações.
-- ============================================================

create table if not exists public.album_likes (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid not null references public.galleries (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (gallery_id, user_id)
);

create index if not exists idx_album_likes_gallery
  on public.album_likes (gallery_id);

alter table public.album_likes enable row level security;

grant select, insert, delete on public.album_likes to authenticated;
grant all on public.album_likes to service_role;

-- Todos os usuários logados veem as curtidas (contagem e quem curtiu).
drop policy if exists "album_likes_select" on public.album_likes;
create policy "album_likes_select" on public.album_likes
  for select to authenticated using (true);

-- Curtir só como você mesmo, e não álbum de quem está bloqueado com você.
drop policy if exists "album_likes_insert_own" on public.album_likes;
create policy "album_likes_insert_own" on public.album_likes
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.galleries g
      where g.id = album_likes.gallery_id
        and not public.is_blocked_between(auth.uid(), g.owner_id)
    )
  );

-- Descurtir só a própria curtida.
drop policy if exists "album_likes_delete_own" on public.album_likes;
create policy "album_likes_delete_own" on public.album_likes
  for delete to authenticated using (user_id = auth.uid());


-- ============================================================
-- Escuta Autoral — Capa do álbum
-- (para bancos que já rodaram o schema antes da capa)
-- ============================================================
alter table public.galleries add column if not exists cover_path text;


-- ============================================================
-- Escuta Autoral — Ordem das faixas
-- (para bancos que já rodaram o schema antes)
-- ============================================================
alter table public.photos add column if not exists track_order integer;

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


-- ============================================================
-- Escuta Autoral — Cidade do artista no perfil
-- ============================================================
alter table public.profiles add column if not exists city text not null default '';
grant select (city), update (city) on public.profiles to authenticated;

-- ============================================================
-- Escuta Autoral — Conta de contratante
-- Artista (padrão) posta álbuns; contratante (produtor, casa de
-- show, bar, evento) tem ficha do espaço e contato, sem álbuns.
-- ============================================================
alter table public.profiles add column if not exists account_type text not null default 'artist'
  check (account_type in ('artist', 'contractor'));
alter table public.profiles add column if not exists venue_type text not null default '';
alter table public.profiles add column if not exists neighborhood text not null default '';
alter table public.profiles add column if not exists capacity integer;
alter table public.profiles add column if not exists styles text not null default '';
alter table public.profiles add column if not exists whatsapp text not null default '';
alter table public.profiles add column if not exists instagram text not null default '';
alter table public.profiles add column if not exists contact_email text not null default '';
grant select (account_type, venue_type, neighborhood, capacity, styles, whatsapp, instagram, contact_email),
      update (account_type, venue_type, neighborhood, capacity, styles, whatsapp, instagram, contact_email),
      insert (account_type)
  on public.profiles to authenticated;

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

-- Repertório do artista: autoral, cover ou os dois.
alter table public.profiles add column if not exists repertoire text not null default ''
  check (repertoire in ('', 'autoral', 'cover', 'ambos'));
grant select (repertoire), update (repertoire) on public.profiles to authenticated;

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

-- Notificações push do aplicativo instalado (PWA).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;
drop policy if exists "push_subscriptions_own" on public.push_subscriptions;
create policy "push_subscriptions_own" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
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
