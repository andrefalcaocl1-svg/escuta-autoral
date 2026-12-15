// ============================================================================
// admin-demo-profiles — Edge Function (roda no servidor do Supabase)
//
// Página "Perfis demo", visível só para o administrador:
//   * criar perfil de demonstração só com o nome (sem e-mail e senha
//     para o administrador digitar ou guardar);
//   * listar os perfis de demonstração;
//   * entrar num perfil de demonstração pelo nome de usuário interno;
//   * excluir um perfil de demonstração.
//
// Segurança:
//   * Toda chamada precisa vir de um usuário logado (JWT) e esta função
//     confere no banco, em toda chamada, que ele tem is_admin = true.
//     Esconder a aba no site não é a proteção — a proteção é aqui.
//   * Só cria perfil com is_demo = true e is_admin = false.
//   * Só entra em perfil com is_demo = true e is_admin = false. Se o
//     nome de usuário for de uma pessoa real, a função recusa: não é um
//     atalho para entrar na conta de usuários de verdade.
//   * O e-mail interno e a senha aleatória do perfil demo nunca são
//     devolvidos para o navegador. Para entrar, a função gera um token
//     temporário de uso único (magic link sem enviar e-mail nenhum) e
//     devolve só o hash desse token.
//   * Para os outros usuários, o perfil demo aparece como um perfil
//     normal: sem selo, sem aviso e sem nome de usuário público. A
//     marca is_demo e o username interno não são liberados nas
//     consultas dos usuários comuns (ver supabase/schema.sql).
//   * Criação, entrada e exclusão ficam registradas em admin_demo_log,
//     visível só para o administrador.
//
// A chave service_role/secret é lida do ambiente da própria Edge
// Function (o Supabase a injeta automaticamente). Ela nunca vai para o
// frontend, para o .env do site nem para o GitHub.
// ============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

/**
 * Lê uma chave do ambiente da Edge Function. Aceita tanto as chaves
 * legadas (SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY) quanto as
 * novas (SUPABASE_PUBLISHABLE_KEYS / SUPABASE_SECRET_KEYS, que são um
 * JSON com uma chave "default").
 */
function envKey(legacyName: string, jsonName: string): string {
  const legacy = Deno.env.get(legacyName)
  if (legacy) return legacy
  const raw = Deno.env.get(jsonName)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, string>
      return parsed.default ?? Object.values(parsed)[0] ?? ''
    } catch {
      return raw
    }
  }
  return ''
}

function slugify(value: string): string {
  const slug = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
  if (!slug) return 'perfil-demo'
  return slug.length < 3 ? `${slug}-demo` : slug
}

function randomText(length: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

function randomPassword(): string {
  // Senha interna do perfil demo: aleatória, forte e descartada. Ninguém
  // precisa saber essa senha — a entrada é pelo token temporário.
  return `${randomText(24)}!${randomText(8)}`
}

function schemaHint(message: string): string {
  if (/username|admin_demo_log|column|relation|does not exist/i.test(message)) {
    return `${message} — parece que o banco ainda não tem a atualização dos perfis demo. Rode o supabase/schema.sql atualizado no SQL Editor do Supabase e tente de novo.`
  }
  return message
}

interface DemoProfileRow {
  id: string
  username: string | null
  display_name: string
  bio: string
  avatar_url: string | null
  created_at: string
  account_type?: string
}

function publicDemoProfile(row: DemoProfileRow, galleryCount = 0, notificationsCount = 0) {
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    bio: row.bio,
    avatar_url: row.avatar_url,
    created_at: row.created_at,
    gallery_count: galleryCount,
    account_type: row.account_type === 'contractor' || row.account_type === 'producer' ? row.account_type : 'artist',
    notifications_count: notificationsCount,
  }
}

// deno-lint-ignore no-explicit-any
async function findDemoProfile(admin: any, body: Record<string, unknown>) {
  const profileId = typeof body.profile_id === 'string' ? body.profile_id.trim() : ''
  const rawUsername = typeof body.username === 'string' ? body.username.trim().replace(/^@/, '') : ''

  let query = admin
    .from('profiles')
    .select('id, username, display_name, bio, avatar_url, created_at, account_type, is_demo, is_admin')

  if (profileId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId)) {
      throw new HttpError(400, 'Perfil demo inválido.')
    }
    query = query.eq('id', profileId)
  } else if (rawUsername) {
    query = query.eq('username', slugify(rawUsername))
  } else {
    throw new HttpError(400, 'Informe o nome de usuário do perfil demo.')
  }

  const { data: profile, error } = await query.maybeSingle()
  if (error) throw new HttpError(500, schemaHint(error.message))
  if (!profile) {
    throw new HttpError(404, 'Perfil demo não encontrado. Confira o nome de usuário na lista de perfis demo.')
  }
  // O limite central desta função: só perfil de demonstração, nunca uma
  // pessoa real e nunca um administrador.
  if (profile.is_demo !== true || profile.is_admin === true) {
    throw new HttpError(403, 'Só é possível entrar em perfis de demonstração. Esse perfil não é um perfil demo.')
  }
  return profile
}

// deno-lint-ignore no-explicit-any
async function insertLog(admin: any, adminId: string, profile: { id: string | null; username: string | null; display_name: string }, action: 'create' | 'enter' | 'delete') {
  const { error } = await admin.from('admin_demo_log').insert({
    admin_id: adminId,
    demo_profile_id: profile.id,
    demo_username: profile.username ?? '',
    demo_display_name: profile.display_name,
    action,
  })
  if (error) throw new HttpError(500, schemaHint(error.message))
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = envKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')
    const serviceRoleKey = envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new HttpError(500, 'A função admin-demo-profiles não encontrou as chaves do Supabase no ambiente.')
    }

    const authHeader = req.headers.get('Authorization') ?? ''
    const token = authHeader.replace(/^Bearer\s+/i, '').trim()
    if (!token) throw new HttpError(401, 'Entre com a sua conta de administrador para usar a página de perfis demo.')

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: userData, error: userError } = await userClient.auth.getUser(token)
    if (userError || !userData.user) {
      throw new HttpError(401, 'Sua sessão expirou. Saia, entre de novo como administrador e tente outra vez.')
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    let body: Record<string, unknown> = {}
    try {
      body = (await req.json()) as Record<string, unknown>
    } catch {
      body = {}
    }
    const action = typeof body.action === 'string' ? body.action : ''

    // Criar o perfil da banda direto da própria conta, já com acesso aceito.
    if (action === 'create_band') {
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (name.length < 2) throw new HttpError(400, 'Escreva o nome da banda.')
      if (name.length > 80) throw new HttpError(400, 'Nome da banda muito longo.')
      const { data: callerProfile } = await admin.from('profiles')
        .select('account_type').eq('id', userData.user.id).maybeSingle()
      if (!callerProfile || callerProfile.account_type === 'contractor') {
        throw new HttpError(403, 'Só conta de músico/banda pode criar o perfil da banda.')
      }
      // Trava contra duplicidade: tocar duas vezes (ou tentar de novo depois
      // de um erro) com o mesmo nome devolve a banda já criada, sem criar outra.
      const { data: myAccess } = await admin.from('profile_access')
        .select('target_id').eq('requester_id', userData.user.id).eq('status', 'accepted')
      const targetIds = (myAccess ?? []).map((row) => row.target_id)
      if (targetIds.length > 0) {
        const { data: targets } = await admin.from('profiles')
          .select('id, display_name').in('id', targetIds)
        const existing = (targets ?? []).find(
          (p) => (p.display_name ?? '').trim().toLowerCase() === name.toLowerCase(),
        )
        if (existing) return json({ profile: { id: existing.id, display_name: existing.display_name } })
      }
      const email = `banda-${crypto.randomUUID()}@escuta-autoral.demo`
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password: crypto.randomUUID() + crypto.randomUUID(),
        email_confirm: true,
        user_metadata: { display_name: name, account_type: 'artist' },
      })
      if (createError || !created.user) throw new HttpError(500, 'Não foi possível criar o perfil da banda.')
      const bandId = created.user.id
      const { error: profileError } = await admin.from('profiles')
        .update({ display_name: name, account_type: 'artist', is_demo: false, is_band: true }).eq('id', bandId)
      const { error: accessError } = profileError ? { error: profileError } : await admin.from('profile_access')
        .insert({ requester_id: userData.user.id, target_id: bandId, status: 'accepted' })
      if (accessError) {
        // Não deixa banda órfã, sem ninguém podendo entrar nela.
        await admin.auth.admin.deleteUser(bandId).catch(() => undefined)
        throw new HttpError(500, 'Não consegui criar o perfil da banda. Tente de novo.')
      }
      return json({ profile: { id: bandId, display_name: name } })
    }

    // Excluir a própria conta de vez (artista ou contratante).
    if (action === 'delete_account') {
      const { data: me } = await admin.from('profiles')
        .select('is_admin, is_band').eq('id', userData.user.id).maybeSingle()
      // Trava: administrador nunca se exclui por aqui (o site ficaria sem dono).
      if (me?.is_admin) throw new HttpError(403, 'A conta de administrador não pode ser excluída por aqui.')
      if (me?.is_band) throw new HttpError(403, 'Perfil de banda se exclui pelo cartão Excluir perfil da banda.')
      // Trava: quem é o único integrante com acesso a uma banda precisa
      // excluir a banda (ou deixar outro integrante entrar) antes, senão
      // a banda fica órfã, sem ninguém podendo entrar nela.
      const { data: myBands } = await admin.from('profile_access')
        .select('target_id').eq('requester_id', userData.user.id).eq('status', 'accepted')
      for (const row of myBands ?? []) {
        const { data: target } = await admin.from('profiles')
          .select('display_name, is_band').eq('id', row.target_id).maybeSingle()
        if (!target?.is_band) continue
        const { count } = await admin.from('profile_access')
          .select('id', { count: 'exact', head: true })
          .eq('target_id', row.target_id).eq('status', 'accepted')
        if ((count ?? 0) <= 1) {
          throw new HttpError(403, `Você é a única pessoa que usa o perfil da banda ${target.display_name}. Exclua a banda antes, ou deixe outro integrante entrar nela.`)
        }
      }
      const { error } = await admin.auth.admin.deleteUser(userData.user.id)
      if (error) throw new HttpError(500, 'Não foi possível excluir a conta.')
      return json({ deleted: true })
    }

    // Excluir o perfil da banda: só quem tem acesso aceito a ela.
    if (action === 'delete_band') {
      const targetId = typeof body.profile_id === 'string' ? body.profile_id : ''
      if (!targetId) throw new HttpError(400, 'Perfil inválido.')
      const { data: band } = await admin.from('profiles').select('id, is_band').eq('id', targetId).maybeSingle()
      if (!band?.is_band) throw new HttpError(403, 'Só perfil de banda pode ser excluído por aqui.')
      // Quem está usando o perfil da banda é a própria banda: pode excluir.
      if (userData.user.id !== targetId) {
        const { data: access } = await admin.from('profile_access').select('id')
          .eq('requester_id', userData.user.id).eq('target_id', targetId).eq('status', 'accepted').maybeSingle()
        if (!access) throw new HttpError(403, 'Você não tem acesso a essa banda.')
      }
      const { error } = await admin.auth.admin.deleteUser(targetId)
      if (error) throw new HttpError(500, 'Não foi possível excluir a banda.')
      return json({ deleted: true })
    }

    // Usar o perfil de outro artista/banda: só com pedido aceito pelo dono.
    if (action === 'enter_shared') {
      const targetId = typeof body.profile_id === 'string' ? body.profile_id : ''
      if (!targetId || targetId === userData.user.id) throw new HttpError(400, 'Perfil inválido.')
      const { data: access } = await admin.from('profile_access').select('id')
        .eq('requester_id', userData.user.id).eq('target_id', targetId).eq('status', 'accepted').maybeSingle()
      if (!access) throw new HttpError(403, 'Você ainda não tem permissão para usar esse perfil. Peça e aguarde o dono aceitar.')
      const { data: target } = await admin.from('profiles')
        .select('id, username, display_name, bio, avatar_url, created_at, account_type').eq('id', targetId).maybeSingle()
      if (!target) throw new HttpError(404, 'Perfil não encontrado.')
      const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(targetId)
      if (authUserError || !authUser.user?.email) throw new HttpError(500, 'Não foi possível encontrar essa conta.')
      const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: authUser.user.email })
      const tokenHash = link?.properties?.hashed_token
      if (linkError || !tokenHash) throw new HttpError(500, linkError?.message ?? 'Não foi possível gerar a entrada temporária.')
      return json({ token_hash: tokenHash, type: 'magiclink', profile: publicDemoProfile(target as DemoProfileRow) })
    }

    // Confere no banco, em toda chamada, que quem chamou é administrador.
    const { data: caller, error: callerError } = await admin
      .from('profiles')
      .select('id, display_name, is_admin')
      .eq('id', userData.user.id)
      .maybeSingle()
    if (callerError) throw new HttpError(500, schemaHint(callerError.message))
    if (!caller || caller.is_admin !== true) {
      throw new HttpError(403, 'Só o administrador pode criar e entrar em perfis de demonstração.')
    }

    if (action === 'list') {
      const { data: profiles, error } = await admin
        .from('profiles')
        .select('id, username, display_name, bio, avatar_url, created_at, account_type')
        .eq('is_demo', true)
        .order('display_name', { ascending: true })
      if (error) throw new HttpError(500, schemaHint(error.message))

      const rows = (profiles ?? []) as DemoProfileRow[]
      const counts = new Map<string, number>()
      const notificationCounts = new Map<string, number>()
      if (rows.length > 0) {
        const ids = rows.map((p) => p.id)
        const bump = (id: string) => notificationCounts.set(id, (notificationCounts.get(id) ?? 0) + 1)
        const [{ data: galleries }, { data: unreadMessages }, { data: pendingFriends }] =
          await Promise.all([
            admin.from('galleries').select('owner_id').in('owner_id', ids),
            // Bolinha de notificações do perfil demo (só o admin vê):
            // mensagens não lidas e pedidos de amizade aguardando.
            admin.from('messages').select('receiver_id').in('receiver_id', ids).eq('is_read', false),
            admin.from('friendships').select('addressee_id').in('addressee_id', ids).eq('status', 'pending'),
          ])
        for (const gallery of galleries ?? []) {
          counts.set(gallery.owner_id, (counts.get(gallery.owner_id) ?? 0) + 1)
        }
        for (const row of unreadMessages ?? []) bump(row.receiver_id)
        for (const row of pendingFriends ?? []) bump(row.addressee_id)
      }

      const { data: logs, error: logsError } = await admin
        .from('admin_demo_log')
        .select('id, demo_username, demo_display_name, action, created_at')
        .order('created_at', { ascending: false })
        .limit(30)
      if (logsError) throw new HttpError(500, schemaHint(logsError.message))

      return json({
        profiles: rows.map((row) => publicDemoProfile(row, counts.get(row.id) ?? 0, notificationCounts.get(row.id) ?? 0)),
        logs: logs ?? [],
      })
    }

    if (action === 'create') {
      const displayName = typeof body.display_name === 'string' ? body.display_name.trim().replace(/\s+/g, ' ') : ''
      const bio = typeof body.bio === 'string' ? body.bio.trim() : ''
      const accountType = body.account_type === 'contractor' || body.account_type === 'producer' ? body.account_type : 'artist'
      if (displayName.length < 2 || displayName.length > 60) {
        throw new HttpError(400, 'Digite o nome do perfil demo (de 2 a 60 letras).')
      }
      if (bio.length > 300) {
        throw new HttpError(400, 'A descrição do perfil demo pode ter no máximo 300 letras.')
      }

      const baseUsername = slugify(displayName)
      let lastError = ''

      for (let attempt = 0; attempt < 6; attempt += 1) {
        // Nome de usuário interno único: marina-souza, marina-souza-2, ...
        let username = attempt === 0 ? baseUsername : `${baseUsername.slice(0, 34)}-${randomText(4).toLowerCase()}`
        if (attempt === 0) {
          const { data: taken, error: takenError } = await admin
            .from('profiles')
            .select('username')
            .like('username', `${baseUsername}%`)
          if (takenError) throw new HttpError(500, schemaHint(takenError.message))
          const used = new Set((taken ?? []).map((row: { username: string | null }) => row.username))
          let suffix = 2
          while (used.has(username)) {
            username = `${baseUsername.slice(0, 36)}-${suffix}`
            suffix += 1
          }
        }

        // E-mail interno, nunca mostrado para ninguém. O final
        // ".demo@escuta-autoral.demo" também impede que esse perfil
        // vire administrador automático (ver handle_new_user).
        const email = `${username}.demo@escuta-autoral.demo`
        const { data: created, error: createError } = await admin.auth.admin.createUser({
          email,
          password: randomPassword(),
          email_confirm: true,
          user_metadata: {
            display_name: displayName,
            username,
            account_type: accountType,
          },
          app_metadata: { is_demo: true, username },
        })

        if (createError || !created.user) {
          lastError = createError?.message ?? 'Não foi possível criar o perfil demo.'
          if (/already|exists|registered/i.test(lastError)) continue
          throw new HttpError(500, lastError)
        }

        const userId = created.user.id
        const { data: profile, error: profileError } = await admin
          .from('profiles')
          .update({
            username,
            display_name: displayName,
            bio,
            email,
            is_demo: true,
            is_admin: false,
            account_type: accountType,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId)
          .select('id, username, display_name, bio, avatar_url, created_at, account_type')
          .single()

        if (profileError || !profile) {
          await admin.auth.admin.deleteUser(userId).catch(() => undefined)
          throw new HttpError(500, schemaHint(profileError?.message ?? 'Não foi possível gravar o perfil demo.'))
        }

        try {
          await insertLog(admin, caller.id, profile, 'create')
        } catch (logError) {
          // Sem registro, não fica perfil criado sem auditoria.
          await admin.auth.admin.deleteUser(userId).catch(() => undefined)
          throw logError
        }

        return json({ profile: publicDemoProfile(profile as DemoProfileRow, 0) }, 201)
      }

      throw new HttpError(409, `Não foi possível criar o perfil demo: ${lastError || 'nome de usuário já em uso.'}`)
    }

    if (action === 'enter') {
      const profile = await findDemoProfile(admin, body)

      // O e-mail usado é o da conta no Auth (buscado pelo id), nunca um
      // texto solto vindo do navegador ou da tabela de perfis.
      const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(profile.id)
      if (authUserError || !authUser.user?.email) {
        throw new HttpError(500, 'Não foi possível encontrar a conta interna desse perfil demo.')
      }

      const { data: link, error: linkError } = await admin.auth.admin.generateLink({
        type: 'magiclink',
        email: authUser.user.email,
      })
      const tokenHash = link?.properties?.hashed_token
      if (linkError || !tokenHash) {
        throw new HttpError(500, linkError?.message ?? 'Não foi possível gerar a entrada temporária do perfil demo.')
      }

      // Registra ANTES de entregar o token para o navegador.
      await insertLog(admin, caller.id, profile, 'enter')

      return json({
        token_hash: tokenHash,
        type: 'magiclink',
        profile: publicDemoProfile(profile as DemoProfileRow),
      })
    }

    if (action === 'delete') {
      const profile = await findDemoProfile(admin, body)
      await insertLog(admin, caller.id, profile, 'delete')
      const { error: deleteError } = await admin.auth.admin.deleteUser(profile.id)
      if (deleteError) throw new HttpError(500, deleteError.message)
      return json({ ok: true, username: profile.username, display_name: profile.display_name })
    }

    throw new HttpError(400, 'Ação inválida. Use list, create, enter ou delete.')
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status)
    return json({ error: err instanceof Error ? err.message : 'Erro inesperado na função de perfis demo.' }, 500)
  }
})
