-- Conta de contratante — rode uma vez no SQL Editor do Supabase
-- (projeto escuta-autoral).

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
