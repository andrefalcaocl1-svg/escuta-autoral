-- Cidade do artista no perfil — rode uma vez no SQL Editor do
-- Supabase (projeto escuta-autoral).

-- ============================================================
-- Escuta Autoral — Cidade do artista no perfil
-- ============================================================
alter table public.profiles add column if not exists city text not null default '';
grant select (city), update (city) on public.profiles to authenticated;
