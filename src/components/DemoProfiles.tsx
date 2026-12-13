import { useEffect, useState } from 'react'
import { resolveImageUrl } from '../lib/supabase'
import { createDemoProfile, deleteDemoProfile, enterDemoProfile, listDemoProfiles } from '../lib/demoAdmin'
import { DEMO_ADMIN_ACTION_LABEL, type DemoAdminLogEntry, type DemoProfileSummary } from '../lib/types'

/**
 * Aba "Perfis demo" — visível SÓ para o administrador.
 *
 * Aqui o administrador cria perfis de demonstração só com o nome (sem
 * e-mail e senha para digitar ou guardar), vê a lista e entra em cada
 * um pelo nome de usuário interno ou pelo botão "Entrar".
 *
 * Para os outros usuários, esses perfis aparecem como perfis normais:
 * sem selo, sem aviso e sem nome de usuário público. A página, a lista
 * e o registro abaixo só existem para o administrador — e a Edge
 * Function admin-demo-profiles confere de novo, no servidor, que quem
 * chamou é administrador e que o perfil é mesmo de demonstração.
 */

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function DemoProfiles({
  adminName,
  onEntered,
}: {
  adminName?: string
  onEntered: () => void
}) {
  const [profiles, setProfiles] = useState<DemoProfileSummary[]>([])
  const [logs, setLogs] = useState<DemoAdminLogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [newName, setNewName] = useState('')
  const [newBio, setNewBio] = useState('')
  const [newType, setNewType] = useState<'artist' | 'contractor' | 'producer'>('artist')
  const [enterUsername, setEnterUsername] = useState('')

  async function load() {
    setLoading(true)
    try {
      const data = await listDemoProfiles()
      setProfiles(data.profiles)
      setLogs(data.logs)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar os perfis demo.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function create(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setInfo('')
    setBusy('create')
    try {
      const profile = await createDemoProfile(newName.trim(), newBio.trim(), newType)
      setNewName('')
      setNewBio('')
      setInfo(
        `Perfil demo criado: ${profile.display_name}${profile.username ? ` (@${profile.username})` : ''}. ` +
          'Para os outros usuários, ele aparece como um perfil normal, sem selo. ' +
          'Clique em "Entrar" para colocar foto, descrição, álbum e músicas nele.',
      )
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar o perfil demo.')
    } finally {
      setBusy('')
    }
  }

  async function enter(profile?: DemoProfileSummary) {
    const username = profile?.username ?? enterUsername.trim()
    if (!profile && !username) {
      setError('Digite o nome de usuário do perfil demo, por exemplo marina-souza.')
      return
    }
    setError('')
    setInfo('')
    setBusy(profile ? `enter-${profile.id}` : 'enter-username')
    try {
      await enterDemoProfile({
        username: profile ? undefined : username,
        profileId: profile?.id,
        adminName,
      })
      onEntered()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar no perfil demo.')
      setBusy('')
    }
  }

  async function remove(profile: DemoProfileSummary) {
    const label = profile.username ? `${profile.display_name} (@${profile.username})` : profile.display_name
    const confirmed = window.confirm(
      `Excluir o perfil demo ${label}?\n\nIsso apaga o perfil, os álbuns, as músicas, os pedidos e as mensagens dele. Não dá para desfazer.`,
    )
    if (!confirmed) return
    setError('')
    setInfo('')
    setBusy(`delete-${profile.id}`)
    try {
      await deleteDemoProfile(profile)
      setInfo(`Perfil demo excluído: ${label}.`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir o perfil demo.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Perfis demo</h2>
        <p className="muted">
          Esta página é só sua, como administrador. Crie um perfil de demonstração só com o nome — sem e-mail e sem
          senha para guardar — e entre nele quando quiser colocar foto, descrição, álbum e músicas.
        </p>
        <p className="muted">
          Para os outros usuários, esses perfis aparecem como perfis normais: <strong>sem selo, sem aviso</strong> e
          sem nome de usuário público. Só você vê esta lista.
        </p>
        {error && <div className="error">{error}</div>}
        {info && <div className="notice">{info}</div>}

        <form onSubmit={(event) => void create(event)}>
          <label>Tipo de conta do perfil demo</label>
          <div className="row">
            <button type="button" className={newType === 'artist' ? '' : 'secondary'} onClick={() => setNewType('artist')}>🎤 Artista / músico</button>
            <button type="button" className={newType === 'contractor' ? '' : 'secondary'} onClick={() => setNewType('contractor')}>🎧 Contratante / casa de show</button>
            <button type="button" className={newType === 'producer' ? '' : 'secondary'} onClick={() => setNewType('producer')}>🎛️ Produtor/empresário</button>
          </div>
          <label htmlFor="demo-name">Nome do perfil demo</label>
          <input
            id="demo-name"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="Ex.: Marina Souza"
            maxLength={60}
            required
          />
          <label htmlFor="demo-bio">Descrição (opcional — dá para mudar depois, entrando no perfil)</label>
          <textarea
            id="demo-bio"
            value={newBio}
            onChange={(event) => setNewBio(event.target.value)}
            placeholder="Ex.: Cantora autoral de MPB, do Rio."
            maxLength={300}
            rows={3}
          />
          <button type="submit" disabled={busy !== ''}>
            {busy === 'create' ? 'Criando...' : 'Criar perfil demo'}
          </button>
        </form>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Entrar pelo nome de usuário</h3>
        <p className="muted">
          O nome de usuário é interno, só para você: ele é criado a partir do nome do perfil (Marina Souza vira
          marina-souza) e não aparece para os outros usuários.
        </p>
        <div className="row">
          <input
            value={enterUsername}
            onChange={(event) => setEnterUsername(event.target.value)}
            placeholder="Ex.: marina-souza"
            style={{ flex: '1 1 220px', margin: 0 }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void enter()
              }
            }}
          />
          <button type="button" disabled={busy !== ''} onClick={() => void enter()}>
            {busy === 'enter-username' ? 'Entrando...' : 'Entrar'}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>Perfis demo criados</h3>
          <button type="button" className="secondary" disabled={busy !== '' || loading} onClick={() => void load()}>
            Atualizar
          </button>
        </div>
        {loading ? (
          <p className="muted">Carregando perfis demo...</p>
        ) : profiles.length === 0 ? (
          <p className="muted">Nenhum perfil demo ainda. Crie o primeiro pelo formulário acima, só com o nome.</p>
        ) : (
          <div style={{ display: 'grid', gap: 12, marginTop: 14 }}>
            {profiles.map((profile) => {
              const avatar = resolveImageUrl('avatars', profile.avatar_url)
              return (
                <div key={profile.id} className="row" style={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
                  <div className="row" style={{ alignItems: 'flex-start', flex: '1 1 280px' }}>
                    <span className="avatar-notifications" aria-hidden="true">
                      {avatar ? (
                        <img className="avatar-sm" src={avatar} alt={profile.display_name} />
                      ) : (
                        <span className="avatar-sm demo-avatar-fallback">
                          {profile.display_name.trim().charAt(0).toUpperCase() || '?'}
                        </span>
                      )}
                      {(profile.notifications_count ?? 0) > 0 && (
                        <span
                          className="tab-badge"
                          title={`${profile.notifications_count} notificação(ões) aguardando neste perfil`}
                        >
                          {(profile.notifications_count ?? 0) > 99 ? '99+' : profile.notifications_count}
                        </span>
                      )}
                    </span>
                    <div>
                      <strong>{profile.display_name}</strong>{' '}<span className="badge ok">{profile.account_type === 'contractor' ? '🎧 Contratante' : profile.account_type === 'producer' ? '🎛️ Produtor/empresário' : '🎤 Artista'}</span>
                      {profile.username && <div className="muted">@{profile.username} (só você vê)</div>}
                      {profile.bio && <div className="muted">{profile.bio}</div>}
                      <div className="muted">
                        {profile.account_type === 'contractor' ? 'contratante demo' : profile.account_type === 'producer' ? 'produtor/empresário demo' : profile.gallery_count === 1 ? '1 álbum' : `${profile.gallery_count} álbuns`} · criado em{' '}
                        {fmtDate(profile.created_at)}
                      </div>
                    </div>
                  </div>
                  <div className="row">
                    <button type="button" disabled={busy !== ''} onClick={() => void enter(profile)}>
                      {busy === `enter-${profile.id}` ? 'Entrando...' : 'Entrar'}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={busy !== ''}
                      onClick={() => void remove(profile)}
                    >
                      {busy === `delete-${profile.id}` ? 'Excluindo...' : 'Excluir'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {logs.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Registro de perfis demo</h3>
          <p className="muted">Só você vê este registro: cada criação, entrada e exclusão fica anotada aqui.</p>
          <div style={{ display: 'grid', gap: 8 }}>
            {logs.map((log) => (
              <div key={log.id} className="muted">
                {fmtDate(log.created_at)} — {DEMO_ADMIN_ACTION_LABEL[log.action] ?? log.action}:{' '}
                {log.demo_display_name}
                {log.demo_username ? ` (@${log.demo_username})` : ''}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
