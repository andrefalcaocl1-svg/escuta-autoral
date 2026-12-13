-- Repertório autoral/cover — rode uma vez no SQL Editor do Supabase
-- (projeto escuta-autoral).

-- Repertório do artista: autoral, cover ou os dois.
alter table public.profiles add column if not exists repertoire text not null default ''
  check (repertoire in ('', 'autoral', 'cover', 'ambos'));
grant select (repertoire), update (repertoire) on public.profiles to authenticated;
