alter table public.profiles add column if not exists is_band boolean not null default false;
grant select (is_band), update (is_band) on public.profiles to authenticated;
grant select, update on public.profiles to service_role;
