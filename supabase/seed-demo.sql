-- ============================================================================
-- ESCUTA AUTORAL — seed-demo.sql (perfis de demonstração, via SQL)
-- Alternativa ao script scripts/seed-demo-users.mjs para a parte de DADOS.
--
-- COMO USAR:
--   1. Rode supabase/schema.sql primeiro (cria as tabelas e is_demo).
--   2. Crie os 4 usuários de demonstração no Auth ANTES de rodar este
--      arquivo — pelo script (passo 1 dele) ou manualmente em
--      Authentication > Users > Add user, com estes e-mails:
--        marina.demo@escuta-autoral.demo
--        rafael.demo@escuta-autoral.demo
--        camila.demo@escuta-autoral.demo
--        debora.demo@escuta-autoral.demo
--      (o trigger handle_new_user cria o perfil de cada um). Este arquivo
--      NÃO consegue criar usuários no Auth sozinho: a tabela profiles tem
--      chave estrangeira para auth.users, por isso o script com a
--      service_role key é o caminho recomendado — ele faz tudo de uma vez.
--   3. Cole este arquivo no SQL Editor e rode. Pode rodar de novo: ele
--      apaga os álbuns demo anteriores e recria (idempotente).
--
-- As músicas são MP3 públicos de exemplo do SoundHelix e as fotos de
-- perfil são imagens do Picsum — nada de pessoas reais. Não vão para o Storage.
-- O arquivo cria também a comunidade falsa "MPB Autoral RJ", criada pela
-- Marina Souza, com 2 álbuns falsos dentro dela (um da Marina e um do
-- Rafael) — ver o bloco no fim do arquivo.
-- ============================================================================

-- MARINA SOUZA ---------------------------------------------------------------
update public.profiles
set display_name = 'Marina Souza',
    username = 'marina-souza',
    bio = 'Cantora e compositora de MPB autoral do Rio. Voz, violão e canções sobre o mar.',
    avatar_url = 'https://picsum.photos/seed/marina-souza/200/200',
    is_demo = true,
    is_admin = false,
    updated_at = now()
where email = 'marina.demo@escuta-autoral.demo';

-- RAFAEL LIMA ----------------------------------------------------------------
update public.profiles
set display_name = 'Rafael Lima',
    username = 'rafael-lima',
    bio = 'Guitarrista e compositor de rock autoral. Banda de garagem, refrão grande.',
    avatar_url = 'https://picsum.photos/seed/rafael-lima/200/200',
    is_demo = true,
    is_admin = false,
    updated_at = now()
where email = 'rafael.demo@escuta-autoral.demo';

-- CAMILA DUARTE --------------------------------------------------------------
update public.profiles
set display_name = 'Camila Duarte',
    username = 'camila-duarte',
    bio = 'Cantora de samba novo e bossa. Componho no violão e canto pela cidade.',
    avatar_url = 'https://picsum.photos/seed/camila-duarte/200/200',
    is_demo = true,
    is_admin = false,
    updated_at = now()
where email = 'camila.demo@escuta-autoral.demo';

-- DÉBORA (usuária de teste do chat) -----------------------------------------
-- Álbum neutro de teste, com fotos de exemplo do Picsum. A mensagem de
-- boas-vindas/teste dela é enviada pelo app (função
-- send_debora_welcome_message) ou pelo script de seed — não por este
-- arquivo SQL, que só cria perfil, álbum e músicas.
update public.profiles
set display_name = 'Débora',
    username = 'debora',
    bio = 'Compositora folk do interior. Voz, violão e histórias do campo.',
    avatar_url = 'https://picsum.photos/seed/debora-campo/200/200',
    is_demo = true,
    is_admin = false,
    updated_at = now()
where email = 'debora.demo@escuta-autoral.demo';

-- Álbuns + músicas (apaga as anteriores de cada demo e recria). --------------
do $$
declare
  v_owner uuid;
  v_gallery uuid;
begin
  -- Marina: Maré Baixa (5 músicas)
  select id into v_owner from public.profiles where email = 'marina.demo@escuta-autoral.demo';
  if v_owner is not null then
    delete from public.galleries where owner_id = v_owner;
    insert into public.galleries (owner_id, title, description, is_private)
    values (v_owner, 'Maré Baixa', 'Meu primeiro álbum autoral: cinco canções de voz e violão.', false)
    returning id into v_gallery;
    insert into public.photos (gallery_id, owner_id, storage_path, caption, media_type) values
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', 'Maré Baixa', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3', 'Mar calmo de manhã', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3', 'Pôr do sol', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3', 'Caminhada na areia', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3', 'Último mergulho do dia', 'audio');
  end if;

  -- Rafael: Garagem (5 músicas)
  select id into v_owner from public.profiles where email = 'rafael.demo@escuta-autoral.demo';
  if v_owner is not null then
    delete from public.galleries where owner_id = v_owner;
    insert into public.galleries (owner_id, title, description, is_private)
    values (v_owner, 'Garagem', 'Rock autoral gravado na garagem, direto e sem maquiagem.', false)
    returning id into v_gallery;
    insert into public.photos (gallery_id, owner_id, storage_path, caption, media_type) values
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3', 'Chegando no quintal', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-7.mp3', 'Mesa posta', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3', 'Todo mundo reunido no quintal', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-9.mp3', 'Sobremesa', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-10.mp3', 'Fim de tarde ao sol', 'audio');
  end if;

  -- Camila: Bicicleta (6 músicas)
  select id into v_owner from public.profiles where email = 'camila.demo@escuta-autoral.demo';
  if v_owner is not null then
    delete from public.galleries where owner_id = v_owner;
    insert into public.galleries (owner_id, title, description, is_private)
    values (v_owner, 'Bicicleta', 'Samba e bossa sobre pedalar pela cidade de manhã.', false)
    returning id into v_gallery;
    insert into public.photos (gallery_id, owner_id, storage_path, caption, media_type) values
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-11.mp3', 'Entrada do parque', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-12.mp3', 'Trilha de bicicleta', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-13.mp3', 'Lago no meio do caminho', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-14.mp3', 'Piquenique', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-15.mp3', 'Flores do jardim', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-16.mp3', 'Voltando para casa', 'audio');
  end if;

  -- Débora: Varanda (5 músicas, álbum neutro de teste)
  select id into v_owner from public.profiles where email = 'debora.demo@escuta-autoral.demo';
  if v_owner is not null then
    delete from public.galleries where owner_id = v_owner;
    insert into public.galleries (owner_id, title, description, is_private)
    values (v_owner, 'Varanda', 'Canções folk gravadas na varanda, com café passado na hora.', false)
    returning id into v_gallery;
    insert into public.photos (gallery_id, owner_id, storage_path, caption, media_type) values
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-17.mp3', 'Manhã no campo', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-18.mp3', 'Café da manhã na varanda', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-19.mp3', 'Passeio pela estrada de terra', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-20.mp3', 'Lago no fim da tarde', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-21.mp3', 'Pôr do sol no campo', 'audio');
  end if;
end $$;

-- Conferência: deve mostrar 4 perfis demo, 6 galerias (4 pessoais + 2 na
-- comunidade "MPB Autoral RJ") e 29 músicas.
select 'perfis demo' as o_que, count(*) as total from public.profiles where is_demo = true;
select 'álbuns demo' as o_que, count(*) as total
from public.galleries g join public.profiles p on p.id = g.owner_id where p.is_demo = true;
select 'músicas demo' as o_que, count(*) as total
from public.photos ph join public.profiles p on p.id = ph.owner_id where p.is_demo = true and ph.media_type = 'audio';

-- COMUNIDADE DE DEMONSTRAÇÃO "FOTOS NA PRAIA" --------------------------------
-- Criada pela Marina Souza (tema de praia) com 2 álbuns falsos dentro:
-- "Ao vivo no bar" (Marina) e "Ensaio aberto" (Rafael).
-- Os 4 perfis demo são membros. As galerias seguem as mesmas regras de
-- álbuns públicos, como todos os do site. Pode rodar de novo: apaga a
-- comunidade anterior e recria. Este bloco vem DEPOIS do bloco acima
-- porque o seed apaga e recria as galerias pessoais de cada demo — se
-- ficasse antes, os álbuns da comunidade seriam apagados junto.
do $$
declare
  v_community uuid;
  v_owner uuid;
  v_gallery uuid;
begin
  select id into v_owner from public.profiles where email = 'marina.demo@escuta-autoral.demo';
  if v_owner is not null then
    -- Apaga a comunidade anterior (e as galerias dela) para recriar.
    for v_community in select id from public.communities where creator_id = v_owner and name = 'MPB Autoral RJ' loop
      delete from public.galleries where community_id = v_community;
      delete from public.communities where id = v_community;
    end loop;
    insert into public.communities (creator_id, name, theme, description)
    values (v_owner, 'MPB Autoral RJ', 'Voz, violão e canção autoral', 'Comunidade de quem compõe e canta MPB autoral no Rio: álbuns, shows e parcerias.')
    returning id into v_community;
    -- Os 4 perfis demo são membros.
    insert into public.community_members (community_id, user_id)
    select v_community, id from public.profiles where is_demo = true
    on conflict (community_id, user_id) do nothing;
    -- Álbum 1: Marina — Ao vivo no bar (4 músicas)
    insert into public.galleries (owner_id, title, description, is_private, community_id)
    values (v_owner, 'Ao vivo no bar', 'Gravação ao vivo de voz e violão, em 4 faixas.', false, v_community)
    returning id into v_gallery;
    insert into public.photos (gallery_id, owner_id, storage_path, caption, media_type) values
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-22.mp3', 'O sol começando a descer', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-23.mp3', 'O céu ficando laranja', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-24.mp3', 'Reflexo no mar', 'audio'),
      (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-25.mp3', 'Última luz do dia', 'audio');
    -- Álbum 2: Rafael — Ensaio aberto (4 músicas)
    select id into v_owner from public.profiles where email = 'rafael.demo@escuta-autoral.demo';
    if v_owner is not null then
      insert into public.galleries (owner_id, title, description, is_private, community_id)
      values (v_owner, 'Ensaio aberto', 'Versões acústicas do repertório da banda.', false, v_community)
      returning id into v_gallery;
      insert into public.photos (gallery_id, owner_id, storage_path, caption, media_type) values
        (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-26.mp3', 'Chegando com as cadeiras', 'audio'),
        (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-27.mp3', 'Caminhada na beira do mar', 'audio'),
        (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-28.mp3', 'Almoço na areia', 'audio'),
        (v_gallery, v_owner, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-29.mp3', 'Brincando na areia', 'audio');
    end if;
  end if;
end $$;
