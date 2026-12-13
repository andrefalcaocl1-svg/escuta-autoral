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
  if (!note?.userId) { res.status(200).json({ skipped: true }); return }

  setVapidDetails('mailto:galerianudista@gmail.com', VAPID_PUBLIC, VAPID_PRIVATE)
  const subs = await supabaseGet(`push_subscriptions?user_id=eq.${note.userId}&select=id,subscription`)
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
