import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { resolveImageUrl, supabase, supabaseConfigured } from './lib/supabase'
import { fetchNotifications } from './lib/notifications'
import { DEMO_AUTO_APPROVE_DELAY_MINUTES, runDeboraWelcomeMessage, runDemoFriendAcceptance } from './lib/demo'
import { PROFILE_PUBLIC_COLUMNS, type Profile } from './lib/types'
import { clearAdminReturn, getAdminReturn, returnToAdmin, type AdminReturn } from './lib/demoAdmin'
import AuthScreen from './components/AuthScreen'
import ProfileTab from './components/ProfileTab'
import UserProfile from './components/UserProfile'
import MyGalleries from './components/MyGalleries'
import Discover from './components/Discover'
import FindPeople from './components/FindPeople'
import ProfileSwitcher from './components/ProfileSwitcher'
import CreateBandButton from './components/CreateBandButton'
import Communities from './components/Communities'
import Chat from './components/Chat'
import Friends from './components/Friends'
import Feed from './components/Feed'
import ShowCalls from './components/ShowCalls'
import Projects, { ProjectProfile, type Project } from './components/Projects'
import Moderation from './components/Moderation'
import Analytics from './components/Analytics'
import DemoProfiles from './components/DemoProfiles'
import SharedView from './components/SharedView'
import Notifications from './components/Notifications'
import Onboarding from './components/Onboarding'
import InstallApp from './components/InstallApp'
import { setAppBadge } from './lib/push'
import MiniPlayer from './components/MiniPlayer'

type Tab = 'feed' | 'galleries' | 'discover' | 'find' | 'projects' | 'calls' | 'communities' | 'friends' | 'chat' | 'profile' | 'moderation' | 'demo-profiles' | 'analytics' | 'notifications'

// Conta 1 acesso por abertura do aplicativo (para o Analytics do administrador).
// Sem isso, reabrir já logado não contava — só login novo contava.
let countedAccessFor: string | null = null
function countAccess(userId: string) {
  if (!supabase || countedAccessFor === userId) return
  countedAccessFor = userId
  void supabase.from('profiles').select('access_count').eq('id', userId).single()
    .then(({ data }) => supabase!.from('profiles')
      .update({ access_count: ((data as { access_count?: number } | null)?.access_count ?? 0) + 1, last_seen_at: new Date().toISOString() })
      .eq('id', userId))
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [tab, setTab] = useState<Tab>('feed')
  const [loading, setLoading] = useState(true)
  // Perfil de outra pessoa aberto (a partir do Descobrir ou do Chat).
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null)
  const [viewingProjectId, setViewingProjectId] = useState<string | null>(null)
  const [onlinePeople, setOnlinePeople] = useState<{ id: string; name: string; avatar: string | null }[] | null>(null)
  const [showOnline, setShowOnline] = useState(false)
  // Pessoa com quem abrir o chat ao trocar para a aba Conversas.
  const [chatTargetId, setChatTargetId] = useState<string | null>(null)
  // Sininho: quantos pedidos pendentes (para mim, como dono) e quantas
  // mensagens não lidas (para mim, como destinatário). Atualiza ao entrar
  // e a cada 15 s, para o número aparecer sem precisar recarregar.
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0)
  const [pendingFriendRequestsCount, setPendingFriendRequestsCount] = useState(0)
  const [notificationsCount, setNotificationsCount] = useState(0)
  // Conta do projeto em uso: postar, álbuns e perfil como o projeto.
  const [actingProject, setActingProject] = useState<Project | null>(null)
  // Quando o administrador entra num perfil demo pela página "Perfis
  // demo", a sessão dele fica guardada só nesta aba para o botão
  // "Voltar para minha conta". Para os outros usuários nada muda: o
  // perfil demo aparece como um perfil normal, sem selo nem aviso.
  const [adminReturn, setAdminReturn] = useState<AdminReturn | null>(() => getAdminReturn())
  const [returningToAdmin, setReturningToAdmin] = useState(false)
  const [returnError, setReturnError] = useState('')
  const [recovering, setRecovering] = useState(
    () => window.location.hash.includes('type=recovery'),
  )
  const [newPassword, setNewPassword] = useState('')
  const [recoveryMsg, setRecoveryMsg] = useState('')

  const [actingRestored, setActingRestored] = useState(false)
  useEffect(() => {
    if (!actingRestored) return
    // Compartilhar álbum em qualquer tela sai como o projeto em uso.
    if (actingProject) localStorage.setItem('ea-acting-project', JSON.stringify({ id: actingProject.id, name: actingProject.name }))
    else localStorage.removeItem('ea-acting-project')
  }, [actingProject, actingRestored])

  useEffect(() => { localStorage.removeItem('ea-acting-project'); setActingRestored(true) }, [])

  // Presença: quem está com o aplicativo aberto agora (igual à Galeria).
  useEffect(() => {
    if (!session?.user || !supabase) { setOnlinePeople(null); return }
    const userId = session.user.id
    const channel = supabase.channel('online', { config: { presence: { key: userId } } })
    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() as Record<string, { name?: string; avatar?: string | null }[]>
        setOnlinePeople(
          Object.entries(state)
            .map(([id, metas]) => ({ id, name: metas[0]?.name || 'Usuário', avatar: metas[0]?.avatar ?? null }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        )
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.track({ name: profile?.display_name || 'Usuário', avatar: profile?.avatar_url ?? null })
        }
      })
    return () => { void supabase?.removeChannel(channel) }
  }, [session, profile?.display_name, profile?.avatar_url])

  useEffect(() => {
    setAppBadge(notificationsCount + unreadMessagesCount + pendingFriendRequestsCount)
  }, [notificationsCount, unreadMessagesCount, pendingFriendRequestsCount])

  // Ao abrir/voltar ao aplicativo, limpa a bolinha se não há nada novo.
  useEffect(() => {
    const clear = () => {
      if (document.visibilityState === 'visible') {
        setAppBadge(0)
        // Fecha os avisos da bandeja: o número do ícone some junto.
        if ('serviceWorker' in navigator) {
          void navigator.serviceWorker.ready
            .then((reg) => reg.getNotifications())
            .then((list) => list.forEach((n) => n.close()))
            .catch(() => undefined)
        }
      }
    }
    clear()
    document.addEventListener('visibilitychange', clear)
    window.addEventListener('focus', clear)
    return () => {
      document.removeEventListener('visibilitychange', clear)
      window.removeEventListener('focus', clear)
    }
  }, [notificationsCount, unreadMessagesCount, pendingFriendRequestsCount])

  function goTab(t: Tab) {
    setTab(t)
    setViewingProfileId(null)
    if (t !== 'chat') setChatTargetId(null)
  }

  async function handleReturnToAdmin() {
    setReturnError('')
    setReturningToAdmin(true)
    try {
      await returnToAdmin()
      setAdminReturn(null)
      goTab('demo-profiles')
    } catch (err) {
      setAdminReturn(getAdminReturn())
      setReturnError(err instanceof Error ? err.message : 'Não foi possível voltar para a conta de administrador.')
    } finally {
      setReturningToAdmin(false)
    }
  }

  async function handleSignOut() {
    clearAdminReturn()
    setAdminReturn(null)
    await supabase?.auth.signOut()
  }

  const shareToken = new URLSearchParams(window.location.search).get('share')

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      // Ao entrar no aplicativo, sempre cai no Feed.
      if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && s?.user) {
        countAccess(s.user.id)
      }
      if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        setTab('feed')
        setViewingProfileId(null)
      }
      setSession(s)
    })
    return () => listener.subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Ao entrar num perfil demo, a sessão troca e o perfil deixa de ser
  // administrador: sai das abas só do admin (Moderação/Perfis demo) para
  // não ficar numa tela em branco. Também relê a sessão de administrador
  // guardada nesta aba para mostrar o botão de voltar.
  useEffect(() => {
    setAdminReturn(getAdminReturn())
    if (profile && !profile.is_admin && (tab === 'moderation' || tab === 'demo-profiles' || tab === 'analytics')) {
      setTab('feed')
      setViewingProfileId(null)
    }
    // Contratante não tem Meus Álbuns: se cair nessa aba, vai para o Feed.
    if ((profile?.account_type === 'contractor' || profile?.account_type === 'producer') && tab === 'galleries') {
      setTab('feed')
      setViewingProfileId(null)
    }
  }, [session, profile, tab])

  useEffect(() => {
    if (!session?.user || !supabase) { setProfile(null); return }
    const client = supabase
    client.from('profiles').select(PROFILE_PUBLIC_COLUMNS).eq('id', session.user.id).single().then(async ({ data }) => {
      if (!data) {
        // Auto-cura: se o trigger de cadastro não criou o perfil (ex.:
        // conta criada antes do schema final), cria agora a partir dos
        // dados da sessão. Sem perfil, criar álbum falha por FK.
        try {
          const meta = session.user.user_metadata ?? {}
          const displayName = typeof meta.display_name === 'string' && meta.display_name ? meta.display_name : (session.user.email ?? '').split('@')[0]
          await client.from('profiles').upsert(
            { id: session.user.id, email: session.user.email ?? '', display_name: displayName },
            { onConflict: 'id', ignoreDuplicates: true },
          )
          const { data: retried } = await client.from('profiles').select(PROFILE_PUBLIC_COLUMNS).eq('id', session.user.id).single()
          if (retried) {
            const retriedProfile = retried as Profile
            try {
              const { data: adminData } = await client.rpc('is_admin')
              retriedProfile.is_admin = adminData === true
            } catch {
              // Banco antigo: segue sem as abas de administrador até recarregar.
            }
            setProfile(retriedProfile)
          }
        } catch {
          // Se falhar, segue sem perfil; a tela de Perfil avisa.
        }
        return
      }
      const prof = data as Profile
      // Sou administrador? A coluna is_admin não é pública (ninguém
      // precisa saber quem é o admin), então ela vem pela função
      // is_admin(), que só responde sobre o próprio usuário logado.
      // É isso que libera as abas Moderação e Perfis demo só para ele.
      try {
        const { data: adminData, error: adminError } = await client.rpc('is_admin')
        if (!adminError) {
          prof.is_admin = adminData === true
        } else {
          // Banco que ainda não rodou o schema novo: tenta a coluna direta.
          const { data: adminRow } = await client
            .from('profiles')
            .select('is_admin')
            .eq('id', session.user.id)
            .single()
          prof.is_admin = (adminRow as { is_admin?: boolean } | null)?.is_admin === true
        }
      } catch {
        prof.is_admin = false
      }
      setProfile(prof)
    })
    // Pedidos de amizade para perfis de demonstração são aceitos
    // automaticamente depois do atraso (padrão: 3 min) — ver src/lib/demo.ts.
    void runDemoFriendAcceptance(supabase, DEMO_AUTO_APPROVE_DELAY_MINUTES)
    // Mensagem de boas-vindas/teste da Débora para o primeiro usuário real
    // com álbum — uma única vez (a função SQL verifica e não duplica).
    void runDeboraWelcomeMessage(supabase)
    const timer = window.setInterval(() => {
    void runDemoFriendAcceptance(supabase, DEMO_AUTO_APPROVE_DELAY_MINUTES)
      void runDeboraWelcomeMessage(supabase)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [session])

  // Bolinhas de Amigos e Conversas: conta pedidos de amizade pendentes
  // e mensagens não lidas. Atualiza ao entrar, ao trocar de aba e a
  // cada 30 s.
  useEffect(() => {
    if (!session?.user || !supabase) { setUnreadMessagesCount(0); setPendingFriendRequestsCount(0); return }
    const userId = session.user.id
    const client = supabase
    async function loadBadgeCounts() {
      try {
        const { count: friendPending } = await client
          .from('friendships')
          .select('id', { count: 'exact', head: true })
          .eq('addressee_id', userId)
          .eq('status', 'pending')
        setPendingFriendRequestsCount(friendPending ?? 0)
      } catch {
        // Mantém o último valor; a próxima atualização tenta de novo.
      }
      try {
        const { count: unread } = await client
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('receiver_id', userId)
          .eq('is_read', false)
        setUnreadMessagesCount(unread ?? 0)
      } catch {
        // Mantém o último valor; a próxima atualização tenta de novo.
      }
    }
    async function loadNotificationsCount() {
      try {
        const seenKey = `ea-notifications-seen-${userId}`
        const seen = localStorage.getItem(seenKey)
        if (!seen) {
          // Primeira vez: a bolinha só conta o que chegar daqui para frente.
          localStorage.setItem(seenKey, new Date().toISOString())
          setNotificationsCount(0)
          return
        }
        const items = await fetchNotifications(userId)
        setNotificationsCount(items.filter((item) => item.at > seen).length)
      } catch {
        // Mantém o último valor; a próxima atualização tenta de novo.
      }
    }
    void loadBadgeCounts()
    void loadNotificationsCount()
    const timer = window.setInterval(() => { void loadBadgeCounts(); void loadNotificationsCount() }, 30_000)
    return () => window.clearInterval(timer)
  }, [session, tab])

  if (shareToken) return <SharedView token={shareToken} />

  if (!supabaseConfigured) {
    return (
      <div className="container">
        <h1>Escuta <span>Autoral</span></h1>
        <div className="card">
          <h2>Falta configurar o Supabase</h2>
          <p>Crie um arquivo <code>.env</code> com <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (veja o <code>.env.example</code>) e rode o <code>supabase/schema.sql</code> no seu projeto. Instruções completas no README.md.</p>
        </div>
      </div>
    )
  }

  if (loading) return <div className="container"><p>Carregando...</p></div>
  if (recovering && session && supabase) {
    return (
      <div className="container" style={{ maxWidth: 520 }}>
        <h1>🎧 Escuta <span style={{ color: 'var(--accent)' }}>Autoral</span></h1>
        <div className="card">
          <h2>Criar senha nova</h2>
          {recoveryMsg && <div className="notice">{recoveryMsg}</div>}
          <form onSubmit={(e) => { e.preventDefault(); void (async () => {
            const { error } = await supabase!.auth.updateUser({ password: newPassword })
            if (error) setRecoveryMsg(error.message)
            else {
              setRecoveryMsg('Senha trocada! Você já está dentro da sua conta.')
              window.history.replaceState(null, '', window.location.pathname)
              setTimeout(() => setRecovering(false), 1200)
            }
          })() }}>
            <label>Nova senha</label>
            <input type="password" required minLength={6} value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)} placeholder="Mínimo 6 caracteres" />
            <button type="submit" style={{ width: '100%' }}>Salvar senha nova</button>
          </form>
        </div>
      </div>
    )
  }
  if (!session || !supabase) return <AuthScreen />

  return (
    <div className="container" style={{ paddingBottom: 110 }}>
      <MiniPlayer />
      <header className="top">
        <div className="row" style={{ gap: 10 }}>
          <div className="brand">🎧 Escuta <span>Autoral</span></div>
          <button className="secondary" onClick={() => void handleSignOut()}>Sair</button>
        </div>
        <div className="row">
          {actingProject ? (
            <span className="row" style={{ gap: 8 }}>
              {actingProject.avatar_path ? (
                <img className="avatar-sm" src={resolveImageUrl('album-tracks', actingProject.avatar_path) ?? ''} alt={actingProject.name} />
              ) : (
                <span className="avatar-sm demo-avatar-fallback">{actingProject.name.slice(0, 1).toUpperCase()}</span>
              )}
              <span>
                <strong>{actingProject.name}</strong>{' '}
                <span className="muted">· {profile?.display_name || 'Você'}</span>
              </span>
            </span>
          ) : (
            <span className="muted">{profile?.display_name || 'Você'}</span>
          )}
          {profile?.is_admin && <span className="badge ok">Administrador</span>}
          {profile?.is_admin && onlinePeople !== null && (
            <button type="button" className="badge" style={{ cursor: 'pointer' }}
              title="Ver quem está online agora" onClick={() => setShowOnline(true)}>
              🟢 {onlinePeople.length} online agora
            </button>
          )}
          {profile?.account_type !== 'contractor' && !profile?.is_band && <CreateBandButton />}
          <ProfileSwitcher userId={session.user.id} />
          <button
            type="button"
            className="avatar-notifications"
            title="Notificações"
            aria-label={notificationsCount > 0 ? `Notificações (${notificationsCount} novas)` : 'Notificações'}
            onClick={() => {
              localStorage.setItem(`ea-notifications-seen-${session.user.id}`, new Date().toISOString())
              setNotificationsCount(0)
              goTab('notifications')
            }}
          >
            {profile?.avatar_url ? (
              <img className="avatar-sm" src={resolveImageUrl('avatars', profile.avatar_url) ?? ''} alt={profile.display_name} />
            ) : (
              <span className="avatar-sm demo-avatar-fallback">
                {(profile?.display_name ?? '?').slice(0, 1).toUpperCase()}
              </span>
            )}
            {notificationsCount > 0 && (
              <span className="tab-badge">{notificationsCount > 99 ? '99+' : notificationsCount}</span>
            )}
          </button>
        </div>
      </header>
      {showOnline && profile?.is_admin && (
        <div className="lightbox" style={{ flexDirection: 'column' }} onClick={() => setShowOnline(false)}>
          <div className="card lightbox-inner" style={{ alignItems: 'stretch', maxWidth: 420, width: '100%', maxHeight: '80vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>🟢 Online agora ({onlinePeople?.length ?? 0})</h2>
            {(onlinePeople ?? []).map((person) => (
              <button key={person.id} type="button" className="secondary"
                style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', marginBottom: 8, textAlign: 'left' }}
                onClick={() => { setShowOnline(false); setViewingProfileId(person.id) }}>
                {person.avatar ? (
                  <img className="avatar-sm" src={resolveImageUrl('avatars', person.avatar) ?? ''} alt={person.name} />
                ) : (
                  <span className="avatar-sm demo-avatar-fallback">{person.name.slice(0, 1).toUpperCase()}</span>
                )}
                <span>{person.name}</span>
              </button>
            ))}
            <button type="button" onClick={() => setShowOnline(false)}>Fechar</button>
          </div>
        </div>
      )}
      {actingProject && (
        <div className="demo-banner" role="status">
          <span>
            Você está usando a conta de <strong>{actingProject.kind === 'venue' ? '🏠' : '🎸'} {actingProject.name}</strong> — posts, álbuns e perfil saem como o projeto.
          </span>
          <button type="button" onClick={() => { setActingProject(null); goTab('projects') }}>
            Voltar para minha conta
          </button>
        </div>
      )}
      {adminReturn && session.user.id !== adminReturn.admin_id && (
        <div className="demo-banner" role="status">
          <span>
            Você está usando o perfil de <strong>{adminReturn.demo_name}</strong>
. Posts, álbuns e perfil saem como {adminReturn.demo_name}.
          </span>
          <button type="button" disabled={returningToAdmin} onClick={() => void handleReturnToAdmin()}>
            {returningToAdmin ? 'Voltando...' : 'Voltar para minha conta'}
          </button>
          {returnError && <span className="demo-banner-error">{returnError}</span>}
        </div>
      )}
      <nav className="tabs">
        <button className={tab === 'feed' ? 'active' : ''} onClick={() => goTab('feed')}>Feed</button>
        {(profile?.account_type === 'artist' || actingProject?.kind === 'artist') && (
          <button className={tab === 'galleries' ? 'active' : ''} onClick={() => goTab('galleries')}>Meus Álbuns</button>
        )}
        <button className={tab === 'discover' ? 'active' : ''} onClick={() => goTab('discover')}>🎧 Descobrir álbuns</button>
        <button className={tab === 'find' ? 'active' : ''} onClick={() => goTab('find')}>🔎 Artista/casa de show</button>
        <button className={tab === 'calls' ? 'active' : ''} onClick={() => goTab('calls')}>📣 Chamadas</button>
        <button className={tab === 'communities' ? 'active' : ''} onClick={() => goTab('communities')}>Comunidades</button>
        <button className={tab === 'friends' ? 'active' : ''} onClick={() => goTab('friends')}>
          Amigos
          {pendingFriendRequestsCount > 0 && (
            <span className="tab-badge" title={`${pendingFriendRequestsCount} pedido(s) de amizade aguardando sua resposta`}>{pendingFriendRequestsCount > 99 ? '99+' : pendingFriendRequestsCount}</span>
          )}
        </button>
        <button className={tab === 'chat' ? 'active' : ''} onClick={() => goTab('chat')}>
          Conversas
          {unreadMessagesCount > 0 && (
            <span className="tab-badge" title={`${unreadMessagesCount} mensagem(ns) não lida(s)`}>{unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}</span>
          )}
        </button>
        <button className={tab === 'profile' ? 'active' : ''} onClick={() => goTab('profile')}>Perfil</button>
        {profile?.is_admin && (
          <button className={tab === 'moderation' ? 'active' : ''} onClick={() => goTab('moderation')}>Moderação</button>
        )}
        {profile?.is_admin && (
          <button className={tab === 'demo-profiles' ? 'active' : ''} onClick={() => goTab('demo-profiles')}>Perfis demo</button>
        )}
        {profile?.is_admin && (
          <button className={tab === 'analytics' ? 'active' : ''} onClick={() => goTab('analytics')}>📊 Analytics</button>
        )}
      </nav>
      {viewingProfileId ? (
        <UserProfile
          userId={session.user.id}
          profileId={viewingProfileId}
          onBack={() => setViewingProfileId(null)}
          onOpenChat={(id) => { setViewingProfileId(null); setChatTargetId(id); setTab('chat') }}
        />
      ) : (
        <>
          {tab === 'feed' && <InstallApp userId={session.user.id} />}
          {tab === 'feed' && profile && <Onboarding profile={profile} onGoTab={goTab} />}
          {tab === 'feed' && <Feed userId={session.user.id} isAdmin={Boolean(profile?.is_admin)} onViewProfile={setViewingProfileId} actingProject={null} />}
          {tab === 'notifications' && <Notifications userId={session.user.id} onGoTab={goTab} />}
          {tab === 'galleries' && (profile?.account_type === 'artist' || actingProject?.kind === 'artist') && <MyGalleries userId={session.user.id} project={null} />}
          {tab === 'discover' && <Discover userId={session.user.id} onViewProfile={setViewingProfileId} />}
          {tab === 'find' && <FindPeople userId={session.user.id} onViewProfile={setViewingProfileId} />}
          {tab === 'calls' && profile && <ShowCalls userId={session.user.id} accountType={profile.account_type ?? 'artist'} onViewProfile={setViewingProfileId} />}
          {tab === 'communities' && <Communities userId={session.user.id} onViewProfile={setViewingProfileId} />}
          {tab === 'friends' && (
            <Friends
              userId={session.user.id}
              onViewProfile={setViewingProfileId}
              onOpenChat={(id) => { setChatTargetId(id); setTab('chat') }}
            />
          )}
          {tab === 'chat' && <Chat key={chatTargetId ?? 'chat'} userId={session.user.id} initialSelectedId={chatTargetId} onViewProfile={setViewingProfileId} />}
          {tab === 'profile' && profile && !actingProject && (
            <ProfileTab
              profile={profile}
              onSaved={(saved) =>
                setProfile((previous) =>
                  previous
                    ? { ...previous, ...saved, is_admin: previous.is_admin }
                    : saved,
                )
              }
            />
          )}
          {tab === 'moderation' && profile?.is_admin && <Moderation />}
          {tab === 'analytics' && profile?.is_admin && <Analytics />}
          {tab === 'demo-profiles' && profile?.is_admin && (
            <DemoProfiles adminName={profile.display_name} onEntered={() => goTab('galleries')} />
          )}
          {tab === 'profile' && !profile && <p className="muted">Carregando perfil... (se ele não aparecer, verifique se o schema.sql foi rodado, incluindo o trigger de criação de perfil).</p>}
        </>
      )}
    </div>
  )
}
