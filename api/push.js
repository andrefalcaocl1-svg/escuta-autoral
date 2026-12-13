import { sendNotification, setVapidDetails } from 'web-push'

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://acpfzjwguloxvlrpuupm.supabase.co'
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const VAPID_PUBLIC = 'BJ8ZjTc7nP_SfDxNJV2UkcZ1cnc9-hUBw7E-8jFCB_yfQGx_G1ASVFMtyzsAVB9dHRo3w7RqEcbMORmHRKEKrJ8'
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY
const WEBHOOK_SECRET = process.env.PUSH_WEBHOOK_SECRET

async function supabaseGet(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  })
  if (!res.ok) return []
  return res.json()
}

async function nameOf(userId) {
  const rows = await supabaseGet(`profiles?id=eq.${userId}&select=display_name`)
  return rows[0]?.display_name || 'Alguém'
}

/** Decide quem recebe e o texto, conforme a tabela que mudou. */
async function notificationFor(table, type, record, oldRecord) {
  if (table === 'messages' && type === 'INSERT') {
    return { userId: record.receiver_id, body: `💬 ${await nameOf(record.sender_id)} te mandou uma mensagem.` }
  }
  if (table === 'friendships' && type === 'INSERT') {
    return { userId: record.addressee_id, body: `👋 ${await nameOf(record.requester_id)} quer ser seu amigo.` }
  }
  if (table === 'friendships' && type === 'UPDATE' && record.status === 'accepted' && oldRecord?.status !== 'accepted') {
    return { userId: record.requester_id, body: `✅ ${await nameOf(record.addressee_id)} aceitou sua amizade.` }
  }
  if (table === 'show_applications' && type === 'INSERT') {
    const calls = await supabaseGet(`show_calls?id=eq.${record.call_id}&select=contractor_id,title`)
    if (!calls[0]) return null
    return { userId: calls[0].contractor_id, body: `🙋 ${await nameOf(record.artist_id)} se candidatou à sua chamada “${calls[0].title}”.` }
  }
  if (table === 'show_applications' && type === 'UPDATE' && record.status !== oldRecord?.status) {
    const calls = await supabaseGet(`show_calls?id=eq.${record.call_id}&select=title`)
    const title = calls[0]?.title || 'show'
    return record.status === 'accepted'
      ? { userId: record.artist_id, body: `🎉 Você foi aceito na chamada “${title}”!` }
      : { userId: record.artist_id, body: `Sua candidatura em “${title}” foi recusada.` }
  }
  if (table === 'show_invites' && type === 'INSERT') {
    return { userId: record.artist_id, body: `📣 ${await nameOf(record.contractor_id)} convidou você para tocar!` }
  }
  if (table === 'show_invites' && type === 'UPDATE' && record.status !== oldRecord?.status) {
    const who = await nameOf(record.artist_id)
    return record.status === 'accepted'
      ? { userId: record.contractor_id, body: `🎉 ${who} aceitou seu convite para tocar!` }
      : { userId: record.contractor_id, body: `${who} recusou seu convite.` }
  }
  if (table === 'project_members' && type === 'INSERT' && record.source === 'invite') {
    const projects = await supabaseGet(`projects?id=eq.${record.project_id}&select=name`)
    return { userId: record.user_id, body: `🎸 Você foi convidado para o projeto “${projects[0]?.name || ''}”!` }
  }
  if (table === 'project_members' && type === 'INSERT' && record.source === 'request') {
    const projects = await supabaseGet(`projects?id=eq.${record.project_id}&select=name,owner_id`)
    if (!projects[0]) return null
    return { userId: projects[0].owner_id, body: `🙋 ${await nameOf(record.user_id)} pediu para participar do projeto “${projects[0].name}”.` }
  }
  if (table === 'project_messages' && type === 'INSERT') {
    const projects = await supabaseGet(`projects?id=eq.${record.project_id}&select=name,owner_id`)
    const members = await supabaseGet(`project_members?project_id=eq.${record.project_id}&status=eq.accepted&select=user_id`)
    const recipients = [...new Set([projects[0]?.owner_id, ...members.map((m) => m.user_id)])]
      .filter((id) => id && id !== record.sender_id)
    return recipients.length
      ? { userIds: recipients, body: `💬 ${await nameOf(record.sender_id)} no chat do projeto “${projects[0]?.name || ''}”.` }
      : null
  }
  return null
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).end(); return }
  if (!SERVICE_KEY || !VAPID_PRIVATE || !WEBHOOK_SECRET) {
    res.status(500).json({ error: 'push não configurado' }); return
  }
  if (req.headers['x-webhook-secret'] !== WEBHOOK_SECRET) {
    res.status(401).end(); return
  }
  const { table, type, record, old_record: oldRecord } = req.body || {}
  if (!table || !record) { res.status(400).end(); return }
  const note = await notificationFor(table, type, record, oldRecord)
  if (!note?.userId && !note?.userIds?.length) { res.status(200).json({ skipped: true }); return }

  setVapidDetails('mailto:galerianudista@gmail.com', VAPID_PUBLIC, VAPID_PRIVATE)
  const recipients = note.userIds ?? [note.userId]
  const subs = await supabaseGet(`push_subscriptions?user_id=in.(${recipients.join(',')})&select=id,subscription`)
  let sent = 0
  for (const sub of subs) {
    try {
      await sendNotification(sub.subscription, JSON.stringify({
        title: 'Escuta Autoral', body: note.body, url: '/', badge: 1,
      }))
      sent += 1
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?id=eq.${sub.id}`, {
          method: 'DELETE',
          headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
        })
      }
    }
  }
  res.status(200).json({ sent })
}
