-- ============================================================================
-- GALERIA SECRETA — remove-demo.sql (remover os perfis de demonstração)
-- Rode no SQL Editor quando não quiser mais os perfis falsos no site.
-- Apaga os 4 usuários demo do Auth — o perfil, as galerias, as fotos, os
-- pedidos e as mensagens são apagados em cascata (on delete cascade).
-- A comunidade falsa "Fotos na Praia" (criada pela Marina) é apagada junto,
-- porque o criador dela é apagado em cascata; as galerias dela viram
-- galerias pessoais antes de serem apagadas com os donos.
-- As fotos de exemplo são URLs do Picsum e não estão no Storage, então
-- não há arquivo para apagar.
-- Alternativa sem SQL: node scripts/seed-demo-users.mjs --remove
-- ============================================================================

delete from auth.users
where email in (
  'marina.demo@escuta-autoral.demo',
  'rafael.demo@escuta-autoral.demo',
  'camila.demo@escuta-autoral.demo',
  'debora.demo@escuta-autoral.demo'
);

-- Conferência: deve voltar 0.
select 'perfis demo restantes' as o_que, count(*) as total
from public.profiles where is_demo = true;
