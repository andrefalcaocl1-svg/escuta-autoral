import { supabase } from './supabase'
import { parseActingPrefix } from './acting'

export interface NotificationItem {
  id: string
  icon: string
  text: string
  at: string
  tab: 'friends' | 'chat' | 'feed' | 'galleries' | 'calls' | 'projects' | 'profile' | 'discover'
}

/**
 * Notificações montadas a partir das interações que já existem no
 * banco (sem tabela nova): pedidos de amizade e amizades aceitas,
 * mensagens não lidas, curtidas nos meus posts do feed, curtidas nos
 * meus álbuns e curtidas nas músicas dos meus álbuns. Quem já viu é controlado no aparelho
 * (localStorage), então a bolinha conta o que chegou depois da
 * última vez que a pessoa abriu as notificações.
 */
export async function fetchNotifications(userId: string): Promise<NotificationItem[]> {
  if (!supabase) return []
  const client = supabase
  const items: NotificationItem[] = []
  const nameIds = new Set<string>()

  const [friendships, messages, myPosts, myGalleries] = await Promise.all([
    client.from('friendships').select('id, requester_id, addressee_id, status, created_at, updated_at')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
      .order('updated_at', { ascending: false }).limit(50),
    client.from('messages').select('id, sender_id, created_at')
      .eq('receiver_id', userId).eq('is_read', false)
      .order('created_at', { ascending: false }).limit(50),
    client.from('feed_posts').select('id, body, kind').eq('author_id', userId).limit(100),
    client.from('galleries').select('id, title').eq('owner_id', userId).limit(100),
  ])

  type Friend = { id: string; requester_id: string; addressee_id: string; status: string; created_at: string; updated_at: string }
  for (const f of ((friendships.data as Friend[]) ?? [])) {
    if (f.addressee_id === userId && f.status === 'pending') {
      nameIds.add(f.requester_id)
      items.push({ id: `friend-in-${f.id}`, icon: '👋', tab: 'friends', at: f.created_at, text: `{${f.requester_id}} quer ser seu amigo` })
    } else if (f.requester_id === userId && f.status === 'accepted') {
      nameIds.add(f.addressee_id)
      items.push({ id: `friend-ok-${f.id}`, icon: '🤝', tab: 'friends', at: f.updated_at, text: `{${f.addressee_id}} aceitou seu pedido de amizade` })
    }
  }

  const msgBySender = new Map<string, { count: number; at: string }>()
  for (const m of ((messages.data as { sender_id: string; created_at: string }[]) ?? [])) {
    const entry = msgBySender.get(m.sender_id) ?? { count: 0, at: m.created_at }
    entry.count += 1
    msgBySender.set(m.sender_id, entry)
  }
  for (const [senderId, entry] of msgBySender) {
    nameIds.add(senderId)
    items.push({
      id: `msg-${senderId}`, icon: '💬', tab: 'chat', at: entry.at,
      text: entry.count === 1 ? `{${senderId}} te mandou uma mensagem` : `{${senderId}} te mandou ${entry.count} mensagens`,
    })
  }

  const postIds = ((myPosts.data as { id: string }[]) ?? []).map((p) => p.id)
  if (postIds.length) {
    const { data: likes } = await client.from('feed_likes')
      .select('id, post_id, user_id, created_at').in('post_id', postIds)
      .neq('user_id', userId).order('created_at', { ascending: false }).limit(50)
    for (const like of ((likes as { id: string; user_id: string; created_at: string }[]) ?? [])) {
      nameIds.add(like.user_id)
      items.push({ id: `feed-like-${like.id}`, icon: '❤️', tab: 'feed', at: like.created_at, text: `{${like.user_id}} curtiu seu post no feed` })
    }
    const { data: comments } = await client.from('feed_comments')
      .select('id, post_id, user_id, body, created_at').in('post_id', postIds)
      .neq('user_id', userId).order('created_at', { ascending: false }).limit(50)
    for (const c of ((comments as { id: string; user_id: string; body: string; created_at: string }[]) ?? [])) {
      nameIds.add(c.user_id)
      items.push({ id: `feed-comment-${c.id}`, icon: '💬', tab: 'feed', at: c.created_at, text: `{${c.user_id}} comentou seu post: “${c.body.slice(0, 80)}”` })
    }
  }

  const { data: myComments } = await client.from('feed_comments')
    .select('id').eq('user_id', userId).limit(200)
  const myCommentIds = ((myComments as { id: string }[]) ?? []).map((c) => c.id)
  if (myCommentIds.length) {
    const { data: commentLikes } = await client.from('feed_comment_likes')
      .select('id, user_id, created_at').in('comment_id', myCommentIds)
      .neq('user_id', userId).order('created_at', { ascending: false }).limit(50)
    for (const l of ((commentLikes as { id: string; user_id: string; created_at: string }[]) ?? [])) {
      nameIds.add(l.user_id)
      items.push({ id: `comment-like-${l.id}`, icon: '❤️', tab: 'feed', at: l.created_at, text: `{${l.user_id}} curtiu seu comentário` })
    }
  }
  const myGalleryRows = (myGalleries.data as { id: string; title: string }[]) ?? []
  if (myGalleryRows.length) {
    const titleByGallery = new Map(myGalleryRows.map((g) => [g.id, g.title]))
    const { data: albumLikes } = await client.from('album_likes')
      .select('id, gallery_id, user_id, created_at').in('gallery_id', myGalleryRows.map((g) => g.id))
      .neq('user_id', userId).order('created_at', { ascending: false }).limit(50)
    for (const like of ((albumLikes as { id: string; gallery_id: string; user_id: string; created_at: string }[]) ?? [])) {
      nameIds.add(like.user_id)
      const title = titleByGallery.get(like.gallery_id) ?? 'seu álbum'
      items.push({ id: `album-like-${like.id}`, icon: '❤️', tab: 'galleries', at: like.created_at, text: `{${like.user_id}} curtiu seu álbum “${title}”` })
    }
    const { data: photos } = await client.from('photos')
      .select('id, gallery_id').in('gallery_id', myGalleryRows.map((g) => g.id)).limit(500)
    const photoRows = (photos as { id: string; gallery_id: string }[]) ?? []
    if (photoRows.length) {
      const galleryByPhoto = new Map(photoRows.map((p) => [p.id, p.gallery_id]))
      const { data: reactions } = await client.from('photo_reactions')
        .select('id, photo_id, user_id, created_at').in('photo_id', photoRows.map((p) => p.id))
        .neq('user_id', userId).order('created_at', { ascending: false }).limit(50)
      for (const r of ((reactions as { id: string; photo_id: string; user_id: string; created_at: string }[]) ?? [])) {
        nameIds.add(r.user_id)
        const title = titleByGallery.get(galleryByPhoto.get(r.photo_id) ?? '') ?? 'seu álbum'
        items.push({ id: `photo-like-${r.id}`, icon: '❤️', tab: 'galleries', at: r.created_at, text: `{${r.user_id}} curtiu uma música do álbum “${title}”` })
      }
    }
  }

  // Chamadas de show: candidatura nova avisa o contratante; a decisão
  // (aceito/recusado) avisa o músico.
  const [{ data: myCalls }, { data: myApplications }] = await Promise.all([
    client.from('show_calls').select('id, title').eq('contractor_id', userId).limit(100),
    client.from('show_applications').select('id, call_id, status, created_at, updated_at')
      .eq('artist_id', userId).order('updated_at', { ascending: false }).limit(50),
  ])
  const myCallRows = (myCalls as { id: string; title: string }[]) ?? []
  if (myCallRows.length) {
    const titleByCall = new Map(myCallRows.map((c) => [c.id, c.title]))
    const { data: incoming } = await client.from('show_applications')
      .select('id, call_id, artist_id, created_at').in('call_id', myCallRows.map((c) => c.id))
      .order('created_at', { ascending: false }).limit(50)
    for (const app of ((incoming as { id: string; call_id: string; artist_id: string; created_at: string }[]) ?? [])) {
      nameIds.add(app.artist_id)
      const title = titleByCall.get(app.call_id) ?? 'sua chamada'
      items.push({ id: `call-app-${app.id}`, icon: '🙋', tab: 'calls', at: app.created_at, text: `{${app.artist_id}} se candidatou à sua chamada “${title}”` })
    }
  }
  const decidedApps = ((myApplications as { id: string; call_id: string; status: string; updated_at: string }[]) ?? [])
    .filter((a) => a.status !== 'pending')
  if (decidedApps.length) {
    const { data: decidedCalls } = await client.from('show_calls')
      .select('id, title, contractor_id').in('id', decidedApps.map((a) => a.call_id))
    const callById = new Map(((decidedCalls as { id: string; title: string; contractor_id: string }[]) ?? [])
      .map((c) => [c.id, c]))
    for (const app of decidedApps) {
      const call = callById.get(app.call_id)
      if (!call) continue
      nameIds.add(call.contractor_id)
      items.push({
        id: `call-decision-${app.id}-${app.status}`,
        icon: app.status === 'accepted' ? '✅' : '📣',
        tab: 'calls',
        at: app.updated_at,
        text: app.status === 'accepted'
          ? `{${call.contractor_id}} aceitou você na chamada “${call.title}”. Bom show!`
          : `{${call.contractor_id}} recusou sua candidatura na chamada “${call.title}”`,
      })
    }
  }

  // Convites diretos: convite novo avisa o músico; a resposta avisa
  // o contratante.
  const [{ data: invitesIn }, { data: invitesOut }] = await Promise.all([
    client.from('show_invites').select('id, contractor_id, show_date, created_at')
      .eq('artist_id', userId).order('created_at', { ascending: false }).limit(50),
    client.from('show_invites').select('id, artist_id, status, updated_at')
      .eq('contractor_id', userId).neq('status', 'pending')
      .order('updated_at', { ascending: false }).limit(50),
  ])
  for (const invite of ((invitesIn as { id: string; contractor_id: string; show_date: string; created_at: string }[]) ?? [])) {
    nameIds.add(invite.contractor_id)
    const when = new Date(`${invite.show_date}T12:00:00`).toLocaleDateString('pt-BR')
    items.push({ id: `invite-in-${invite.id}`, icon: '📣', tab: 'calls', at: invite.created_at, text: `{${invite.contractor_id}} convidou você para tocar em ${when}` })
  }
  for (const invite of ((invitesOut as { id: string; artist_id: string; status: string; updated_at: string }[]) ?? [])) {
    nameIds.add(invite.artist_id)
    items.push({
      id: `invite-out-${invite.id}-${invite.status}`,
      icon: invite.status === 'accepted' ? '✅' : '📣',
      tab: 'calls',
      at: invite.updated_at,
      text: invite.status === 'accepted'
        ? `{${invite.artist_id}} aceitou seu convite para tocar. Bom show!`
        : `{${invite.artist_id}} recusou seu convite para tocar`,
    })
  }

  // Pedidos para usar meu perfil / resposta ao meu pedido.
  const [{ data: accessIn }, { data: accessOut }] = await Promise.all([
    client.from('profile_access').select('id, requester_id, status, created_at').eq('target_id', userId).limit(100),
    client.from('profile_access').select('id, target_id, status, updated_at').eq('requester_id', userId).limit(100),
  ])
  for (const r of ((accessIn as { id: string; requester_id: string; status: string; created_at: string }[]) ?? [])) {
    if (r.status !== 'pending') continue
    nameIds.add(r.requester_id)
    items.push({ id: `access-in-${r.id}`, icon: '🙋', tab: 'profile', at: r.created_at,
      text: `{${r.requester_id}} pediu para usar seu perfil. Aceite ou recuse na aba Perfil.` })
  }
  for (const r of ((accessOut as { id: string; target_id: string; status: string; updated_at: string }[]) ?? [])) {
    if (r.status !== 'accepted') continue
    nameIds.add(r.target_id)
    items.push({ id: `access-out-${r.id}`, icon: '✅', tab: 'discover', at: r.updated_at,
      text: `{${r.target_id}} aceitou seu pedido. Agora você pode usar esse perfil.` })
  }

  // Projetos: convite avisa o convidado; pedido avisa o dono do projeto.
  const [{ data: myMemberships }, { data: myProjects }] = await Promise.all([
    client.from('project_members').select('id, project_id, status, source, created_at, updated_at')
      .eq('user_id', userId).limit(100),
    client.from('projects').select('id, name').eq('owner_id', userId).limit(100),
  ])
  const memberships = (myMemberships as { id: string; project_id: string; status: string; source: string; created_at: string; updated_at: string }[]) ?? []
  const ownedProjects = (myProjects as { id: string; name: string }[]) ?? []
  const projectIds = [...new Set([...memberships.map((m) => m.project_id), ...ownedProjects.map((p) => p.id)])]
  if (projectIds.length) {
    const [{ data: projectRows }, { data: requests }] = await Promise.all([
      client.from('projects').select('id, name').in('id', projectIds),
      ownedProjects.length
        ? client.from('project_members').select('id, project_id, user_id, created_at')
            .in('project_id', ownedProjects.map((p) => p.id))
            .eq('source', 'request').eq('status', 'pending')
        : Promise.resolve({ data: [] }),
    ])
    const projectName = new Map(((projectRows as { id: string; name: string }[]) ?? []).map((p) => [p.id, p.name]))
    for (const m of memberships) {
      if (m.status === 'pending' && m.source === 'invite') {
        items.push({ id: `project-invite-${m.id}`, icon: '🎸', tab: 'projects', at: m.created_at,
          text: `Você foi convidado para participar do projeto “${projectName.get(m.project_id) ?? ''}”` })
      } else if (m.status === 'accepted') {
        items.push({ id: `project-member-${m.id}`, icon: '🎸', tab: 'projects', at: m.updated_at,
          text: `Você faz parte do projeto “${projectName.get(m.project_id) ?? ''}”` })
      }
    }
    // Mensagens no chat dos seus projetos avisam na sua conta pessoal.
    const { data: projectMsgs } = await client.from('project_messages')
      .select('id, project_id, sender_id, body, created_at')
      .in('project_id', projectIds).neq('sender_id', userId)
      .order('created_at', { ascending: false }).limit(30)
    for (const msg of ((projectMsgs as { id: string; project_id: string; sender_id: string; body: string; created_at: string }[]) ?? [])) {
      nameIds.add(msg.sender_id)
      items.push({ id: `project-msg-${msg.id}`, icon: '💬', tab: 'chat', at: msg.created_at,
        text: parseActingPrefix(msg.body).asName
          ? `${parseActingPrefix(msg.body).asName} mandou mensagem no projeto “${projectName.get(msg.project_id) ?? ''}”: ${parseActingPrefix(msg.body).text.slice(0, 80)}`
          : `{${msg.sender_id}} mandou mensagem no projeto “${projectName.get(msg.project_id) ?? ''}”: ${msg.body.slice(0, 80)}` })
    }
    for (const r of ((requests as { id: string; project_id: string; user_id: string; created_at: string }[]) ?? [])) {
      nameIds.add(r.user_id)
      items.push({ id: `project-request-${r.id}`, icon: '🙋', tab: 'projects', at: r.created_at,
        text: `{${r.user_id}} pediu para participar do projeto “${projectName.get(r.project_id) ?? ''}”` })
    }
  }

  const { data: profiles } = nameIds.size
    ? await client.from('profiles').select('id, display_name').in('id', [...nameIds])
    : { data: [] }
  const nameById = new Map(((profiles as { id: string; display_name: string }[]) ?? []).map((p) => [p.id, p.display_name]))
  for (const item of items) {
    item.text = item.text.replace(/\{([0-9a-f-]{36})\}/g, (_m, id: string) => nameById.get(id) ?? 'Alguém')
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60)
}
