import { useEffect, useRef, useState } from 'react'
import UserChip from './UserChip'
import { parseActingPrefix, withActingPrefix } from '../lib/acting'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { PROFILE_PUBLIC_COLUMNS, type Friendship, type Message, type Profile } from '../lib/types'
import { blockUser } from '../lib/friends'
import { DEMO_AUTO_APPROVE_DELAY_MINUTES, runDemoFriendAcceptance } from '../lib/demo'

interface Conversation {
  other: Profile
  lastMessage: Message
  unread: number
}

function formatTime(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return sameDay
    ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
        ' ' +
        d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export default function Chat({ userId, initialSelectedId, onViewProfile }: { userId: string; initialSelectedId?: string | null; onViewProfile?: (profileId: string) => void }) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  // Só amigos: a lista de nova conversa e as conversas abertas são
  // apenas com quem tem amizade aceita (regra também no banco).
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [friendsLoaded, setFriendsLoaded] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId ?? null)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [groups, setGroups] = useState<{ id: string; name: string; kind: string; last?: string; lastAt?: string }[]>([])
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null)
  const [groupMessages, setGroupMessages] = useState<{ id: string; sender_id: string; body: string; created_at: string; senderName?: string }[]>([])
  const [groupDraft, setGroupDraft] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  async function loadConversations() {
    if (!supabase) return
    const { data: msgs, error: e1 } = await supabase
      .from('messages')
      .select('*')
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order('created_at', { ascending: true })
    if (e1) { setError(e1.message); return }
    const list = (msgs as Message[]) ?? []
    if (list.length === 0) { setConversations([]); return }

    const otherIds = [...new Set(list.map((m) => (m.sender_id === userId ? m.receiver_id : m.sender_id)))]
    const { data: profs } = await supabase.from('profiles').select(PROFILE_PUBLIC_COLUMNS).in('id', otherIds)
    const byId = new Map(((profs as Profile[]) ?? []).map((p) => [p.id, p]))
    const convs: Conversation[] = otherIds
      .map((otherId) => {
        const mine = list.filter((m) => m.sender_id === otherId || m.receiver_id === otherId)
        const other = byId.get(otherId)
        if (!other) return null
        return {
          other,
          lastMessage: mine[mine.length - 1],
          unread: mine.filter((m) => m.receiver_id === userId && !m.is_read).length,
        }
      })
      .filter((c): c is Conversation => c !== null)
      .sort((a, b) => b.lastMessage.created_at.localeCompare(a.lastMessage.created_at))
    setConversations(convs)
  }

  async function loadProfiles() {
    if (!supabase) return
    await runDemoFriendAcceptance(supabase, DEMO_AUTO_APPROVE_DELAY_MINUTES)
    const { data: fs } = await supabase
      .from('friendships')
      .select('*')
      .eq('status', 'accepted')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
    const friendIds = ((fs as Friendship[]) ?? []).map((f) =>
      f.requester_id === userId ? f.addressee_id : f.requester_id,
    )
    if (friendIds.length === 0) {
      setProfiles([])
      setFriendsLoaded(true)
      return
    }
    const { data } = await supabase
      .from('profiles')
      .select(PROFILE_PUBLIC_COLUMNS)
      .in('id', friendIds)
      .order('display_name', { ascending: true })
    setProfiles(((data as Profile[]) ?? []))
    setFriendsLoaded(true)
  }

  async function loadMessages(otherId: string) {
    if (!supabase) return
    const { data, error: e } = await supabase
      .from('messages')
      .select('*')
      .or(
        `and(sender_id.eq.${userId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${userId})`,
      )
      .order('created_at', { ascending: true })
    if (e) { setError(e.message); return }
    setMessages((data as Message[]) ?? [])
    // Marca como lidas as mensagens recebidas nesta conversa.
    await supabase
      .from('messages')
      .update({ is_read: true })
      .eq('receiver_id', userId)
      .eq('sender_id', otherId)
      .eq('is_read', false)
  }

  async function loadGroups() {
    if (!supabase) return
    const [{ data: owned }, { data: memberships }] = await Promise.all([
      supabase.from('projects').select('id, name, kind').eq('owner_id', userId),
      supabase.from('project_members').select('project_id').eq('user_id', userId).eq('status', 'accepted'),
    ])
    const memberIds = ((memberships as { project_id: string }[]) ?? []).map((m) => m.project_id)
    const { data: memberProjects } = memberIds.length
      ? await supabase.from('projects').select('id, name, kind').in('id', memberIds)
      : { data: [] }
    const all = [...((owned as typeof groups) ?? []), ...((memberProjects as typeof groups) ?? [])]
    const unique = [...new Map(all.map((g) => [g.id, g])).values()]
    if (unique.length) {
      const { data: lastMsgs } = await supabase.from('project_messages')
        .select('project_id, body, created_at').in('project_id', unique.map((g) => g.id))
        .order('created_at', { ascending: false }).limit(100)
      for (const g of unique) {
        const last = ((lastMsgs as { project_id: string; body: string; created_at: string }[]) ?? [])
          .find((m) => m.project_id === g.id)
        if (last) { g.last = last.body; g.lastAt = last.created_at }
      }
    }
    setGroups(unique)
  }

  async function loadGroupMessages(projectId: string) {
    if (!supabase) return
    const { data } = await supabase.from('project_messages').select('*')
      .eq('project_id', projectId).order('created_at', { ascending: true }).limit(200)
    const msgs = (data as typeof groupMessages) ?? []
    const ids = [...new Set(msgs.map((m) => m.sender_id))]
    const { data: profs } = ids.length
      ? await supabase.from('profiles').select('id, display_name').in('id', ids)
      : { data: [] }
    const byId = new Map(((profs as { id: string; display_name: string }[]) ?? []).map((pr) => [pr.id, pr.display_name]))
    setGroupMessages(msgs.map((m) => ({ ...m, senderName: byId.get(m.sender_id) ?? 'Alguém' })))
  }

  async function sendGroup() {
    if (!supabase || !selectedGroupId || !groupDraft.trim()) return
    const { error } = await supabase.from('project_messages').insert({
      project_id: selectedGroupId, sender_id: userId, body: withActingPrefix(groupDraft.trim()).slice(0, 2000),
    })
    if (error) setError(error.message)
    else { setGroupDraft(''); await loadGroupMessages(selectedGroupId); await loadGroups() }
  }

  useEffect(() => {
    void loadConversations()
    void loadGroups()
    void loadProfiles()
    const timer = window.setInterval(() => { void loadConversations(); void loadGroups() }, 10_000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  useEffect(() => {
    if (!selectedId) { setMessages([]); return }
    void loadMessages(selectedId)
    const timer = window.setInterval(() => void loadMessages(selectedId), 10_000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  useEffect(() => {
    if (!selectedGroupId) { setGroupMessages([]); return }
    void loadGroupMessages(selectedGroupId)
    const timer = window.setInterval(() => void loadGroupMessages(selectedGroupId), 10_000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroupId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, groupMessages])

  function openConversation(otherId: string) {
    setSelectedId(otherId)
    setError('')
  }

  async function send() {
    const body = draft.trim()
    if (!body || !selectedId || !supabase || sending) return
    setSending(true)
    setError('')
    try {
      const { error } = await supabase.from('messages').insert({
        sender_id: userId,
        receiver_id: selectedId,
        body: withActingPrefix(body).slice(0, 2000),
      })
      if (error) throw error
      setDraft('')
      await loadMessages(selectedId)
      await loadConversations()
    } catch (err) {
      const raw = err instanceof Error ? err.message : ''
      setError(
        /row-level security|policy/i.test(raw)
          ? 'Vocês não são mais amigos (ou houve um bloqueio), então o chat entre vocês está fechado.'
          : raw || 'Erro ao enviar a mensagem.',
      )
    } finally {
      setSending(false)
    }
  }

  const selected = profiles.find((p) => p.id === selectedId) ?? null
  const selectedNotFriend = Boolean(selectedId && friendsLoaded && !selected)

  async function confirmBlock() {
    if (!selected) return
    const name = selected.display_name || 'esta pessoa'
    const ok = window.confirm(
      `Bloquear ${name}?\n\n` +
        'Vocês deixam de ser amigos, o chat entre vocês para de funcionar, ' +
        'os acessos aos álbuns um do outro são revogados e ela não poderá ' +
        'te mandar pedidos de amizade nem de acesso. Dá para desbloquear na aba Amigos.',
    )
    if (!ok) return
    try {
      await blockUser(userId, selected.id)
      setSelectedId(null)
      setMessages([])
      await loadProfiles()
      await loadConversations()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível bloquear.')
    }
  }

  return (
    <div>
      <h2>Conversas</h2>
      <p className="muted">
        O chat só funciona entre amigos. Para falar com alguém novo, envie um
        pedido de amizade na aba Amigos ou no perfil da pessoa. Os álbuns são públicos para todo mundo logado.
      </p>
      {selectedNotFriend && (
        <div className="notice">
          Vocês ainda não são amigos, então o chat está fechado. Envie um pedido
          de amizade na aba Amigos ou no perfil da pessoa — quando ela aceitar,
          a conversa libera.
          {onViewProfile && selectedId && (
            <button className="secondary" style={{ marginLeft: 10 }} onClick={() => onViewProfile(selectedId)}>
              Ver perfil
            </button>
          )}
        </div>
      )}
      {error && <div className="error">{error}</div>}

      {groups.length > 0 && (
        <>
          <h3>💬 Grupos dos projetos</h3>
          <div className="chat-list" style={{ marginBottom: 16 }}>
            {groups.map((g) => (
              <button key={g.id}
                className={`chat-list-item${selectedGroupId === g.id ? ' active' : ''}`}
                onClick={() => { setSelectedGroupId(selectedGroupId === g.id ? null : g.id); setSelectedId(null) }}>
                <span style={{ textAlign: 'left', minWidth: 0 }}>
                  <strong>{g.kind === 'venue' ? '🏠' : '🎸'} {g.name}</strong>
                  <span className="muted" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {g.last ?? 'Chat do grupo — diga oi!'}
                  </span>
                </span>
                {g.lastAt && <span className="muted">{formatTime(g.lastAt)}</span>}
              </button>
            ))}
          </div>
          {selectedGroupId && (
            <div className="chat-view" style={{ marginBottom: 20 }}>
              <strong>{groups.find((g) => g.id === selectedGroupId)?.name}</strong>
              <div className="chat-messages">
                {groupMessages.length === 0 ? (
                  <p className="muted">Nenhuma mensagem ainda. Escreva a primeira abaixo.</p>
                ) : groupMessages.map((m) => (
                  <div key={m.id} className={`chat-msg${m.sender_id === userId ? ' mine' : ''}`}>
                    <div><strong>{parseActingPrefix(m.body).asName ?? (m.sender_id === userId ? 'Você' : m.senderName)}:</strong> {parseActingPrefix(m.body).text}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{formatTime(m.created_at)}</div>
                  </div>
                ))}
                <div ref={bottomRef} />
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <input value={groupDraft} onChange={(e) => setGroupDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void sendGroup() }}
                  placeholder="Mensagem para o grupo…" maxLength={2000} style={{ margin: 0, flex: 1 }} />
                <button onClick={() => void sendGroup()} disabled={!groupDraft.trim()}>Enviar</button>
              </div>
            </div>
          )}
        </>
      )}

      <label>Nova conversa</label>
      <select
        value=""
        onChange={(e) => { if (e.target.value) openConversation(e.target.value) }}
      >
        <option value="">{profiles.length ? 'Escolha um amigo para conversar…' : 'Você ainda não tem amigos para conversar'}</option>
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.display_name || 'Usuário'}
          </option>
        ))}
      </select>

      {conversations.length === 0 && !selected ? (
        <p className="muted">
          {profiles.length
            ? 'Você ainda não tem conversas. Escolha um amigo acima para começar.'
            : 'Você ainda não tem amigos. Vá na aba Amigos, adicione alguém e, quando a pessoa aceitar, a conversa libera aqui.'}
        </p>
      ) : (
        <div className="chat-layout">
          <div className="chat-list">
            {conversations.map((c) => (
              <button
                key={c.other.id}
                className={`chat-list-item${selectedId === c.other.id ? ' active' : ''}`}
                onClick={() => openConversation(c.other.id)}
              >
                <span className="row" style={{ gap: 8 }}>
                  {c.other.avatar_url ? (
                    <img className="avatar-sm" src={resolveImageUrl('avatars', c.other.avatar_url) ?? ''} alt={c.other.display_name} />
                  ) : (
                    <span className="avatar-sm" />
                  )}
                  <span style={{ textAlign: 'left', minWidth: 0 }}>
                    <strong>{c.other.display_name || 'Usuário'}</strong>
                    {c.unread > 0 && <span className="badge ok" style={{ marginLeft: 6 }}>{c.unread} nova{c.unread > 1 ? 's' : ''}</span>}
                    <span className="muted" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.lastMessage.sender_id === userId ? 'Você: ' : ''}{c.lastMessage.body}
                    </span>
                  </span>
                </span>
                <span className="muted">{formatTime(c.lastMessage.created_at)}</span>
              </button>
            ))}
          </div>

          {selected && (
            <div className="chat-view">
              <div className="row">
                <UserChip
                  userId={selected.id}
                  name={selected.display_name || 'Usuário'}
                  avatarUrl={selected.avatar_url}
                  subtitle={selected.bio || undefined}
                  onViewProfile={onViewProfile}
                />
                {onViewProfile && (
                  <button className="secondary" style={{ marginLeft: 'auto' }} onClick={() => onViewProfile(selected.id)}>
                    Ver perfil
                  </button>
                )}
                <button className="danger" onClick={() => void confirmBlock()}>
                  Bloquear
                </button>
              </div>

              <div className="chat-messages">
                {messages.length === 0 ? (
                  <p className="muted">Nenhuma mensagem ainda. Escreva a primeira abaixo.</p>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={`chat-msg${m.sender_id === userId ? ' mine' : ''}`}>
                      <div>{parseActingPrefix(m.body).asName ? <><strong>{parseActingPrefix(m.body).asName}:</strong> </> : null}{parseActingPrefix(m.body).text}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{formatTime(m.created_at)}</div>
                    </div>
                  ))
                )}
                <div ref={bottomRef} />
              </div>

              <div className="row" style={{ marginTop: 10 }}>
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void send() }}
                  placeholder="Escreva uma mensagem…"
                  maxLength={2000}
                  style={{ margin: 0, flex: 1 }}
                />
                <button onClick={() => void send()} disabled={sending || !draft.trim()}>
                  Enviar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
