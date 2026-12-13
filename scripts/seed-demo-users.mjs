// ============================================================================
// ESCUTA AUTORAL — seed de perfis de demonstração
// Cria 4 músicos FALSOS (de demonstração) com 1 álbum público cada.
// As músicas são faixas de exemplo do SoundHelix (MP3 públicos de teste)
// e as fotos de perfil são imagens do Picsum — nada de pessoas reais.
// O seed cria também a comunidade falsa "MPB Autoral RJ", criada pela
// Marina Souza, com 2 álbuns falsos dentro dela (um da Marina e um do
// Rafael) — ver o fim do seed().
// A Débora é a usuária de teste do chat: além da galeria, ela envia uma
// mensagem de boas-vindas/teste para o primeiro
// usuário real que já criou um álbum — ver o fim do seed() e a função
// SQL send_debora_welcome_message() em supabase/schema.sql.
//
// COMO USAR (rode no seu computador, nunca no frontend e nunca no GitHub):
//   1. No Supabase, rode primeiro o supabase/schema.sql (SQL Editor).
//   2. Em Supabase > Project Settings > API, copie a Project URL e a
//      chave SERVICE_ROLE (só para este script, local — NUNCA coloque a
//      service_role no frontend, no .env do app ou no GitHub).
//   3. Rode:
//        SUPABASE_URL=https://SEU-PROJETO.supabase.co \
//        SUPABASE_SERVICE_ROLE_KEY=sua-service-role-key \
//        node scripts/seed-demo-users.mjs
//      Ou crie um arquivo .env.seed (não versionado) com essas duas
//      variáveis — o script lê .env.seed, .env.local e .env, nesta ordem.
//   4. Para remover tudo depois: node scripts/seed-demo-users.mjs --remove
//
// A senha dos 4 usuários demo é a mesma, definida por DEMO_USER_PASSWORD
// (padrão abaixo). É uma conta de demonstração com senha conhecida e
// pública — troque-a antes de divulgar o site, ou remova os demos com
// --remove. Qualquer pessoa com essa senha pode entrar como um perfil demo.
// ============================================================================

import { createClient } from '@supabase/supabase-js'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')

// Lê variáveis de um arquivo .env simples (linhas CHAVE=valor), sem dependências.
function loadEnvFile(path) {
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}
for (const f of ['.env.seed', '.env.local', '.env']) loadEnvFile(join(ROOT, f))

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD || 'TrocarSenhaDemo123!'

if (process.argv.includes('--remove')) {
  await removeDemos()
  process.exit(0)
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error(
    'Faltam variáveis: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY\n' +
      '(export no terminal ou arquivo .env.seed — veja o cabeçalho do script).',
  )
  process.exit(1)
}
if (!process.env.DEMO_USER_PASSWORD) {
  console.warn(
    'Aviso: usando a senha demo padrão. Defina DEMO_USER_PASSWORD com uma senha sua.',
  )
}

// ---------------------------------------------------------------------------
// Os 4 perfis falsos. avatar_url e storage_path guardam URLs do Picsum;
// o app as exibe diretamente (ver resolveImageUrl em src/lib/supabase.ts).
// ---------------------------------------------------------------------------
const DEMOS = [
  {
    email: 'marina.demo@escuta-autoral.demo',
    username: 'marina-souza',
    display_name: 'Marina Souza',
    bio: 'Cantora e compositora de MPB autoral do Rio. Voz, violão e canções sobre o mar.',
    avatar: 'https://picsum.photos/seed/marina-souza/200/200',
    gallery: {
      title: 'Maré Baixa',
      description: 'Meu primeiro álbum autoral: cinco canções de voz e violão.',
      photos: [
        { song: 1, caption: 'Maré Baixa' },
        { song: 2, caption: 'Cais' },
        { song: 3, caption: 'Pôr do Sol' },
        { song: 4, caption: 'Areia' },
        { song: 5, caption: 'Último Mergulho' },
      ],
    },
  },
  {
    email: 'rafael.demo@escuta-autoral.demo',
    username: 'rafael-lima',
    display_name: 'Rafael Lima',
    bio: 'Guitarrista e compositor de rock autoral. Banda de garagem, refrão grande.',
    avatar: 'https://picsum.photos/seed/rafael-lima/200/200',
    gallery: {
      title: 'Garagem',
      description: 'Rock autoral gravado na garagem, direto e sem maquiagem.',
      photos: [
        { song: 6, caption: 'Garagem' },
        { song: 7, caption: 'Sábado' },
        { song: 8, caption: 'Todo Mundo Junto' },
        { song: 9, caption: 'Sobremesa' },
        { song: 10, caption: 'Fim de Tarde' },
      ],
    },
  },
  {
    email: 'camila.demo@escuta-autoral.demo',
    username: 'camila-duarte',
    display_name: 'Camila Duarte',
    bio: 'Cantora de samba novo e bossa. Componho no violão e canto pela cidade.',
    avatar: 'https://picsum.photos/seed/camila-duarte/200/200',
    gallery: {
      title: 'Bicicleta',
      description: 'Samba e bossa sobre pedalar pela cidade de manhã.',
      photos: [
        { song: 11, caption: 'Bicicleta' },
        { song: 12, caption: 'Trilha' },
        { song: 13, caption: 'Lago' },
        { song: 14, caption: 'Piquenique' },
        { song: 15, caption: 'Flores' },
        { song: 16, caption: 'Voltando pra Casa' },
      ],
    },
  },
  {
    email: 'debora.demo@escuta-autoral.demo',
    username: 'debora',
    display_name: 'Débora',
    bio: 'Compositora folk do interior. Voz, violão e histórias do campo.',
    avatar: 'https://picsum.photos/seed/debora-campo/200/200',
    gallery: {
      title: 'Varanda',
      description: 'Canções folk gravadas na varanda, com café passado na hora.',
      photos: [
        { song: 17, caption: 'Manhã no Campo' },
        { song: 18, caption: 'Café na Varanda' },
        { song: 19, caption: 'Estrada de Terra' },
        { song: 20, caption: 'Lago' },
        { song: 21, caption: 'Pôr do Sol no Campo' },
      ],
    },
  },
]

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function findUserIdByEmail(email) {
  let page = 1
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 })
    if (error) throw error
    const found = data.users.find((u) => u.email === email)
    if (found) return found.id
    if (data.users.length < 100) return null
    page += 1
  }
}

async function seed() {
  for (const demo of DEMOS) {
    // 1) Usuário no Auth (o trigger handle_new_user cria o perfil).
    let userId = await findUserIdByEmail(demo.email)
    if (!userId) {
      const { data, error } = await admin.auth.admin.createUser({
        email: demo.email,
        password: DEMO_PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: demo.display_name },
      })
      if (error) throw new Error(`${demo.email}: ${error.message}`)
      userId = data.user.id
      console.log(`Criado: ${demo.display_name} (${demo.email})`)
    } else {
      console.log(`Já existia: ${demo.display_name} — reutilizando a conta.`)
    }

    // 2) Perfil: foto, descrição e flag de demonstração.
    // is_admin = false de propósito: perfis falsos nunca são
    // administradores (o trigger também exclui e-mails demo do
    // admin automático — ver handle_new_user em supabase/schema.sql).
    const { error: profileError } = await admin
      .from('profiles')
      .update({
        display_name: demo.display_name,
        username: demo.username,
        bio: demo.bio,
        avatar_url: demo.avatar,
        is_demo: true,
        is_admin: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
    if (profileError) throw new Error(`${demo.email} (perfil): ${profileError.message}`)

    // 3) Álbum (idempotente: apaga o álbum demo anterior e recria).
    await admin.from('galleries').delete().eq('owner_id', userId)
    const { data: gallery, error: galleryError } = await admin
      .from('galleries')
      .insert({
        owner_id: userId,
        title: demo.gallery.title,
        description: demo.gallery.description,
        is_private: false,
      })
      .select()
      .single()
    if (galleryError) throw new Error(`${demo.email} (álbum): ${galleryError.message}`)

    // 4) Músicas de exemplo (MP3 públicos do SoundHelix, não vão para o Storage).
    const { error: photosError } = await admin.from('photos').insert(
      demo.gallery.photos.map((p) => ({
        gallery_id: gallery.id,
        owner_id: userId,
        storage_path: `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-${p.song}.mp3`,
        caption: p.caption,
        media_type: 'audio',
      })),
    )
    if (photosError) throw new Error(`${demo.email} (músicas): ${photosError.message}`)
    console.log(`  Álbum "${demo.gallery.title}" com ${demo.gallery.photos.length} músicas.`)

  }

  // Mensagem de boas-vindas/teste da Débora: se já houver um usuário real
  // com galeria, ela envia uma única mensagem neutra de boas-vindas para
  // o primeiro deles (o criador da galeria mais antiga). Se ainda não
  // houver usuário real com galeria, nada é enviado agora — o app envia
  // depois, na primeira verificação (ver send_debora_welcome_message()
  // em supabase/schema.sql). Nunca duplica: só envia se ainda não existir
  // mensagem da Débora para essa pessoa.
  try {
    const deboraId = await findUserIdByEmail('debora.demo@escuta-autoral.demo')
    if (deboraId) {
      // Primeiro usuário real (is_demo = false) que já criou uma galeria
      // (galeria mais antiga primeiro) — mesma regra da função SQL
      // send_debora_welcome_message() em supabase/schema.sql.
      let firstReal = null
      const { data: galleryRows } = await admin
        .from('galleries')
        .select('owner_id')
        .order('created_at', { ascending: true })
      for (const g of galleryRows ?? []) {
        const { data: prof } = await admin
          .from('profiles')
          .select('id, is_demo')
          .eq('id', g.owner_id)
          .single()
        if (prof && !prof.is_demo) { firstReal = prof; break }
      }
      if (firstReal) {
        const { data: existing } = await admin
          .from('messages')
          .select('id')
          .eq('sender_id', deboraId)
          .eq('receiver_id', firstReal.id)
          .limit(1)
        if (!existing || existing.length === 0) {
          await admin.from('messages').insert({
            sender_id: deboraId,
            receiver_id: firstReal.id,
            body: 'Oi! Sou a Débora, bem-vindo(a) à Escuta Autoral! Criei um álbum de teste com algumas músicas — se quiser, peça acesso para ouvir e ver como o player funciona. E pode me chamar por aqui no chat sempre que quiser testar uma conversa. 🙂',
          })
          console.log('Mensagem de boas-vindas da Débora enviada para o primeiro usuário real.')
        }
      }
    }
  } catch (err) {
    console.warn('Aviso: não foi possível enviar a mensagem da Débora agora:', err.message)
    console.warn('O app envia depois, na primeira verificação (ver README).')
  }

  // Comunidade de demonstração "MPB Autoral RJ", criada pela Marina Souza,
  // com tema de MPB autoral — e 2 álbuns falsos dentro dela, criados por membros
  // (a Marina e o Rafael, que também são membros). As galerias seguem as
  // MESMAS regras de privacidade das pessoais: só o dono e quem tem acesso
  // aprovado veem as fotos — e como os donos são demos, o acesso é
  // aprovado automaticamente em ~3 min, como nos álbuns pessoais deles.
  // Idempotente: apaga a comunidade anterior (e as galerias dela) e recria.
  try {
    const marinaId = await findUserIdByEmail('marina.demo@escuta-autoral.demo')
    const rafaelId = await findUserIdByEmail('rafael.demo@escuta-autoral.demo')
    const camilaId = await findUserIdByEmail('camila.demo@escuta-autoral.demo')
    const deboraId2 = await findUserIdByEmail('debora.demo@escuta-autoral.demo')
    if (marinaId) {
      const { data: oldCommunities } = await admin
        .from('communities')
        .select('id')
        .eq('creator_id', marinaId)
        .eq('name', 'MPB Autoral RJ')
      for (const oc of oldCommunities ?? []) {
        await admin.from('galleries').delete().eq('community_id', oc.id)
        await admin.from('communities').delete().eq('id', oc.id)
      }
      const { data: community, error: communityError } = await admin
        .from('communities')
        .insert({
          creator_id: marinaId,
          name: 'MPB Autoral RJ',
          theme: 'Voz, violão e canção autoral',
          description: 'Comunidade de quem compõe e canta MPB autoral no Rio: álbuns, shows e parcerias.',
        })
        .select()
        .single()
      if (communityError) throw new Error(`comunidade demo: ${communityError.message}`)
      // Os 4 perfis demo são membros da comunidade.
      const memberIds = [marinaId, rafaelId, camilaId, deboraId2].filter(Boolean)
      await admin.from('community_members').insert(
        memberIds.map((id) => ({ community_id: community.id, user_id: id })),
      )
      const albums = [
        {
          ownerId: marinaId,
          title: 'Ao vivo no bar',
          description: 'Gravação ao vivo de voz e violão, em 4 faixas.',
          photos: [
            { song: 22, caption: 'Abertura' },
            { song: 23, caption: 'Céu Laranja' },
            { song: 24, caption: 'Reflexo' },
            { song: 25, caption: 'Última Luz' },
          ],
        },
        {
          ownerId: rafaelId,
          title: 'Maré Baixa',
          description: 'Versões acústicas do repertório da banda.',
          photos: [
            { song: 26, caption: 'Chegando' },
            { song: 27, caption: 'Beira do Mar' },
            { song: 28, caption: 'Almoço' },
            { song: 29, caption: 'Areia' },
          ],
        },
      ]
      for (const album of albums) {
        if (!album.ownerId) continue
        const { data: g, error: gError } = await admin
          .from('galleries')
          .insert({
            owner_id: album.ownerId,
            title: album.title,
            description: album.description,
            is_private: false,
            community_id: community.id,
          })
          .select()
          .single()
        if (gError) throw new Error(`álbum demo "${album.title}": ${gError.message}`)
        const { error: phError } = await admin.from('photos').insert(
          album.photos.map((p) => ({
            gallery_id: g.id,
            owner_id: album.ownerId,
            storage_path: `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-${p.song}.mp3`,
            caption: p.caption,
            media_type: 'audio',
          })),
        )
        if (phError) throw new Error(`músicas do álbum "${album.title}": ${phError.message}`)
        console.log(`  Comunidade "MPB Autoral RJ": álbum "${album.title}" com ${album.photos.length} músicas.`)
      }
    }
  } catch (err) {
    console.warn('Aviso: não foi possível criar a comunidade de demonstração:', err.message)
  }

  console.log('\nPronto! Os 4 perfis de demonstração aparecem na aba Descobrir.')
  console.log('Login dos demos (se quiser entrar como um deles):')
  for (const d of DEMOS) console.log(`  ${d.email} / senha definida em DEMO_USER_PASSWORD`)
}

async function removeDemos() {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY para remover os demos.')
    process.exit(1)
  }
  for (const demo of DEMOS) {
    const userId = await findUserIdByEmail(demo.email)
    if (!userId) {
      console.log(`Não encontrado (já removido?): ${demo.email}`)
      continue
    }
    // Apagar o usuário do Auth apaga o perfil, os álbuns, as músicas e os
    // pedidos em cascata (on delete cascade). Os MP3 de exemplo não
    // estão no Storage, então não há nada para apagar lá.
    const { error } = await admin.auth.admin.deleteUser(userId)
    if (error) throw new Error(`${demo.email}: ${error.message}`)
    console.log(`Removido: ${demo.display_name} (${demo.email})`)
  }
  console.log('\nPronto! Perfis de demonstração removidos.')
}

await seed()
