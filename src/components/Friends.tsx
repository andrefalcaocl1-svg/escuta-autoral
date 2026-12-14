import { useEffect, useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { formatSupabaseError } from '../lib/errors'
import { DEMO_AUTO_APPROVE_DELAY_MINUTES, runDemoFriendAcceptance } from '../lib/demo'
import {
  blockUser,
  removeFriendship,
  respondFriendRequest,
  sendFriendRequest,
  unblockUser,
} from '../lib/friends'
import { PROFILE_PUBLIC_COLUMNS, type Friendship, type Profile, type UserBlock } from '../lib/types'
import UserChip from './UserChip'
import HouseProducerButton from './HouseProducerButton'

/**
 * Aba Amigos: pedidos de amizade recebidos/enviados, lista de amigos
 * (o chat só funciona entre amigos), pessoas para adicionar e a lista
 * de bloqueados (só quem bloqueou vê). Bloquear desfaz a amizade e
 * revoga os acessos aos álbuns entre os dois.
 */
export default function Friends({
  userId,
  onViewProfile,
  onOpenChat,
}: {
  userId: string
  onViewProfile?: (profileId: string) => void
  onOpenChat?: (profileId: string) => void
}) {
  const [friendships, setFriendships] = useState<Friendship[]>([])
  const [blocks, setBlocks] = useState<UserBlock[]>([])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [typeFilter, setTypeFilter] = useState<'all' | 'artist' | 'producer' | 'contractor'>('all')

  async function load() {
    if (!supabase) return
    await runDemoFriendAcceptance(supabase, DEMO_AUTO_APPROVE_DELAY_MINUTES)
    const [{ data: fs, error: e1 }, { data: bs }, { data: ps }] = await Promise.all([
      supabase
        .from('friendships')
        .select('*')
        .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
        .order('created_at', { ascending: false }),
      supabase.from('user_blocks').select('*').eq('blocker_id', userId),
      supabase
        .from('profiles')
        .select(PROFILE_PUBLIC_COLUMNS)
        .neq('id', userId)
        .order('display_name', { ascending: true }),
    ])
    if (e1) setError(formatSupabaseError(e1, 'Erro ao carregar amizades.'))
    setFriendships((fs as Friendship[]) ?? [])
    setBlocks((bs as UserBlock[]) ?? [])
    setProfiles((ps as Profile[]) ?? [])
  }
  useEffect(() => { void load() }, [userId])

  const byId = new Map(profiles.map((p) => [p.id, p]))
  const blockedIds = new Set(blocks.map((b) => b.blocked_id))
  const otherId = (f: Friendship) => (f.requester_id === userId ? f.addressee_id : f.requester_id)
  const incoming = friendships.filter((f) => f.status === 'pending' && f.addressee_id === userId)
  const outgoing = friendships.filter((f) => f.status === 'pending' && f.requester_id === userId)
  const friends = friendships.filter((f) => f.status === 'accepted')
  const relatedIds = new Set(friendships.map(otherId))
  const suggestions = profiles.filter((p) => !relatedIds.has(p.id) && !blockedIds.has(p.id)
    && (typeFilter === 'all' || (p.account_type ?? 'artist') === typeFilter))

  async function act(fn: () => Promise<void>, okMessage: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setInfo('')
    try {
      await fn()
      setInfo(okMessage)
      await load()
    } catch (err) {
      setError(formatSupabaseError(err, 'Não foi possível concluir. Tente de novo.'))
    } finally {
      setBusy(false)
    }
  }

  function confirmBlock(profile: Profile) {
    const ok = window.confirm(
      `Bloquear ${profile.display_name || 'esta pessoa'}?\n\n` +
        'Vocês deixam de ser amigos, o chat entre vocês para de funcionar, ' +
        'os acessos aos álbuns um do outro são revogados e ela não poderá ' +
        'te mandar pedidos de amizade nem de acesso. Dá para desbloquear depois.',
    )
    if (!ok) return
    void act(() => blockUser(userId, profile.id), `${profile.display_name || 'Usuário'} foi bloqueado(a).`)
  }

  function personRow(profile: Profile | undefined, actions: React.ReactNode, note?: string) {
    if (!profile) return null
    return (
      <div key={profile.id} className="card">
        <UserChip
          userId={profile.id}
          name={profile.display_name || 'Usuário'}
          avatarUrl={profile.avatar_url}
          subtitle={[profile.bio, note].filter(Boolean).join(' · ') || undefined}
          onViewProfile={onViewProfile}
        />
        <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          {actions}
          <HouseProducerButton userId={userId} profileId={profile.id}
            profileName={profile.display_name || 'Usuário'} profileType={profile.account_type} />
        </div>
      </div>
    )
  }

  return (
    <div>
      <h2>Amigos</h2>
      <p className="muted">
        O chat só funciona entre amigos. Envie um pedido de amizade e, quando a
        pessoa aceitar, vocês já podem conversar. Os álbuns são públicos para todo mundo logado, amigo ou não.
      </p>
      {error && <div className="error">{error}</div>}
      {info && <div className="notice">{info}</div>}

      <h2>Pedidos de amizade recebidos</h2>
      {incoming.length === 0 ? (
        <p className="muted">Nenhum pedido aguardando sua resposta.</p>
      ) : (
        incoming.map((f) =>
          personRow(byId.get(otherId(f)), (
            <>
              <button disabled={busy} onClick={() => void act(() => respondFriendRequest(f.id, true), 'Amizade aceita! Já podem conversar no chat.')}>
                Aceitar amizade
              </button>
              <button className="secondary" disabled={busy} onClick={() => void act(() => respondFriendRequest(f.id, false), 'Pedido recusado.')}>
                Recusar
              </button>
              {onViewProfile && (
                <button className="secondary" onClick={() => onViewProfile(otherId(f))}>Ver perfil</button>
              )}
            </>
          )),
        )
      )}

      <h2>Meus amigos</h2>
      {friends.length === 0 ? (
        <p className="muted">Você ainda não tem amigos por aqui. Adicione alguém abaixo.</p>
      ) : (
        friends.map((f) => {
          const profile = byId.get(otherId(f))
          if (!profile) return null
          return personRow(profile, (
            <>
              {onOpenChat && <button onClick={() => onOpenChat(profile.id)}>Conversar</button>}
              {onViewProfile && (
                <button className="secondary" onClick={() => onViewProfile(profile.id)}>Ver perfil</button>
              )}
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Desfazer a amizade com ${profile.display_name || 'esta pessoa'}? O chat entre vocês para de funcionar.`)) {
                    void act(() => removeFriendship(f.id), 'Amizade desfeita.')
                  }
                }}
              >
                Desfazer amizade
              </button>
              <button className="danger" disabled={busy} onClick={() => confirmBlock(profile)}>
                Bloquear
              </button>
            </>
          ))
        })
      )}

      <h2>Pedidos enviados</h2>
      {outgoing.length === 0 ? (
        <p className="muted">Nenhum pedido aguardando resposta.</p>
      ) : (
        outgoing.map((f) =>
          personRow(
            byId.get(otherId(f)),
            <button className="secondary" disabled={busy} onClick={() => void act(() => removeFriendship(f.id), 'Pedido cancelado.')}>
              Cancelar pedido
            </button>,
            '⏳ Aguardando a resposta…',
          ),
        )
      )}

      <h2>Encontrar pessoas</h2>
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
        <button type="button" className={typeFilter === 'all' ? '' : 'secondary'} onClick={() => setTypeFilter('all')}>Todos</button>
        <button type="button" className={typeFilter === 'artist' ? '' : 'secondary'} onClick={() => setTypeFilter('artist')}>🎤 Artista</button>
        <button type="button" className={typeFilter === 'producer' ? '' : 'secondary'} onClick={() => setTypeFilter('producer')}>🎛️ Produtor/empresário</button>
        <button type="button" className={typeFilter === 'contractor' ? '' : 'secondary'} onClick={() => setTypeFilter('contractor')}>🎧 Casa de show</button>
      </div>
      {suggestions.length === 0 ? (
        <p className="muted">Nenhuma pessoa nova desse tipo para adicionar agora.</p>
      ) : (
        suggestions.map((profile) =>
          personRow(profile, (
            <>
              <button
                disabled={busy}
                onClick={() => void act(() => sendFriendRequest(userId, profile.id), `Pedido de amizade enviado para ${profile.display_name || 'Usuário'}.`)}
              >
                Adicionar amigo
              </button>
              {onViewProfile && (
                <button className="secondary" onClick={() => onViewProfile(profile.id)}>Ver perfil</button>
              )}
              <button className="danger" disabled={busy} onClick={() => confirmBlock(profile)}>
                Bloquear
              </button>
            </>
          )),
        )
      )}

      <h2>Bloqueados</h2>
      {blocks.length === 0 ? (
        <p className="muted">Você não bloqueou ninguém.</p>
      ) : (
        blocks.map((b) =>
          personRow(
            byId.get(b.blocked_id),
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void act(() => unblockUser(userId, b.blocked_id), 'Desbloqueado. Para conversar de novo, é preciso um novo pedido de amizade aceito.')}
            >
              Desbloquear
            </button>,
            '🚫 Bloqueado por você — sem chat, sem pedidos de amizade nem de acesso.',
          ),
        )
      )}
    </div>
  )
}
