import { useCallback, useEffect, useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { formatSupabaseError } from '../lib/errors'
import AlbumPlayer from './AlbumPlayer'
import PhotoUpload from './PhotoUpload'
import UserChip from './UserChip'
import HouseProducerButton from './HouseProducerButton'
import { sortTracks, type Gallery, type Photo } from '../lib/types'

export interface Project {
  id: string
  owner_id: string
  kind: 'artist' | 'venue'
  name: string
  description: string
  city: string
  styles: string
  avatar_path?: string | null
  created_at: string
}

interface Member {
  id: string
  project_id: string
  user_id: string
  role: 'admin' | 'member'
  status: 'pending' | 'accepted'
  source: 'invite' | 'request'
  name?: string
  account_type?: string
  instrument?: string
}

interface GroupMessage { id: string; sender_id: string; body: string; created_at: string; senderName?: string }

const TYPE_LABEL: Record<string, string> = {
  artist: '🎤 Artista', contractor: '🎧 Contratante', producer: '🎛️ Produtor/empresário',
}

export default function Projects({
  userId, accountType, onViewProfile, onEnterProject, initialProfileProjectId,
}: {
  userId: string
  accountType: 'artist' | 'contractor' | 'producer'
  onViewProfile: (id: string) => void
  onEnterProject: (project: Project) => void
  initialProfileProjectId?: string | null
}) {
  const [projects, setProjects] = useState<Project[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [city, setCity] = useState('')
  const [styles, setStyles] = useState('')
  const [inviteSearch, setInviteSearch] = useState('')
  const [candidates, setCandidates] = useState<{ id: string; display_name: string; account_type: string; city?: string }[]>([])
  const [messages, setMessages] = useState<GroupMessage[]>([])
  const [messageText, setMessageText] = useState('')
  const [albums, setAlbums] = useState<Gallery[]>([])
  const [tracksByAlbum, setTracksByAlbum] = useState<Record<string, Photo[]>>({})
  const [albumTitle, setAlbumTitle] = useState('')
  const [ownerNames, setOwnerNames] = useState<Record<string, string>>({})
  const [seeking, setSeeking] = useState<boolean | null>(null)
  const [showProducers, setShowProducers] = useState(false)
  const [profileProjectId, setProfileProjectId] = useState<string | null>(initialProfileProjectId ?? null)
  const [profileAlbums, setProfileAlbums] = useState<Gallery[]>([])
  const [producers, setProducers] = useState<{ id: string; display_name: string; avatar_url: string | null; bio: string | null; city: string | null; styles: string | null }[]>([])
  const [postText, setPostText] = useState('')

  const load = useCallback(async () => {
    if (!supabase) return
    const [projRes, memRes] = await Promise.all([
      supabase.from('projects').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('project_members').select('*').limit(1000),
    ])
    if (projRes.error) {
      setError(formatSupabaseError(projRes.error, 'Erro ao carregar projetos (o SQL de projetos já foi rodado?).'))
      setLoading(false)
      return
    }
    setProjects((projRes.data as Project[]) ?? [])
    const mems = (memRes.data as Member[]) ?? []
    const ids = [...new Set([...mems.map((m) => m.user_id),
      ...((projRes.data as Project[]) ?? []).map((p) => p.owner_id)])]
    const { data: profiles } = ids.length
      ? await supabase.from('profiles').select('id, display_name, account_type, instrument').in('id', ids)
      : { data: [] }
    const byId = new Map(((profiles as { id: string; display_name: string; account_type: string; instrument?: string }[]) ?? [])
      .map((p) => [p.id, p]))
    setOwnerNames(Object.fromEntries([...byId.values()].map((p) => [p.id, p.instrument ? `${p.display_name} · 🎸 ${p.instrument}` : p.display_name])))
    setMembers(mems.map((m) => ({
      ...m,
      name: byId.get(m.user_id)?.display_name ?? 'Alguém',
      account_type: byId.get(m.user_id)?.account_type,
      instrument: byId.get(m.user_id)?.instrument,
    })))
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!initialProfileProjectId || !supabase) return
    setProfileProjectId(initialProfileProjectId)
    void supabase.from('galleries').select('*').eq('project_id', initialProfileProjectId)
      .order('created_at', { ascending: false })
      .then(({ data }) => setProfileAlbums((data as Gallery[]) ?? []))
  }, [initialProfileProjectId])

  const open = projects.find((p) => p.id === openId) ?? null
  const myMembership = open ? members.find((m) => m.project_id === open.id && m.user_id === userId) : undefined
  const isMember = Boolean(open && (open.owner_id === userId || myMembership?.status === 'accepted'))
  const isAdmin = Boolean(open && (open.owner_id === userId || (myMembership?.status === 'accepted' && myMembership.role === 'admin')))
  const canJoin = open
    ? (open.kind === 'artist' ? ['artist', 'producer'].includes(accountType) : accountType === 'producer')
    : false

  const loadDetail = useCallback(async () => {
    if (!supabase || !openId) return
    const [msgRes, albRes] = await Promise.all([
      supabase.from('project_messages').select('*').eq('project_id', openId)
        .order('created_at', { ascending: true }).limit(200),
      supabase.from('galleries').select('*').eq('project_id', openId)
        .order('created_at', { ascending: false }),
    ])
    const msgs = (msgRes.data as GroupMessage[]) ?? []
    const ids = [...new Set(msgs.map((m) => m.sender_id))]
    const { data: profiles } = ids.length
      ? await supabase.from('profiles').select('id, display_name').in('id', ids)
      : { data: [] }
    const byId = new Map(((profiles as { id: string; display_name: string }[]) ?? []).map((p) => [p.id, p.display_name]))
    setMessages(msgs.map((m) => ({ ...m, senderName: byId.get(m.sender_id) ?? 'Alguém' })))
    const alb = (albRes.data as Gallery[]) ?? []
    setAlbums(alb)
    if (alb.length) {
      const { data: trackRows } = await supabase.from('photos').select('*')
        .in('gallery_id', alb.map((a) => a.id))
      const grouped: Record<string, Photo[]> = {}
      for (const t of ((trackRows as Photo[]) ?? [])) {
        grouped[t.gallery_id] = [...(grouped[t.gallery_id] ?? []), t]
      }
      for (const k of Object.keys(grouped)) grouped[k] = sortTracks(grouped[k])
      setTracksByAlbum(grouped)
    }
  }, [openId])

  useEffect(() => {
    if (openId) void loadDetail()
    const timer = setInterval(() => { if (openId) void loadDetail() }, 15000)
    return () => clearInterval(timer)
  }, [openId, loadDetail])

  async function createProject() {
    if (!supabase || !name.trim()) return
    const kind = accountType === 'contractor' ? 'venue' : 'artist'
    const { data, error: err } = await supabase.from('projects').insert({
      owner_id: userId, kind, name: name.trim(), description: description.trim(),
      city: city.trim(), styles: styles.trim(),
    }).select('*').single()
    if (err) { setError(formatSupabaseError(err, 'Erro ao criar o projeto.')); return }
    setName(''); setDescription(''); setCity(''); setStyles('')
    await load()
    setOpenId((data as Project).id)
  }

  async function searchCandidates() {
    if (!supabase || !open) return
    const types = open.kind === 'artist' ? ['artist', 'producer'] : ['producer']
    const { data } = await supabase.from('profiles')
      .select('id, display_name, account_type, city')
      .in('account_type', types).neq('id', userId)
      .ilike('display_name', `%${inviteSearch.trim()}%`).limit(20)
    setCandidates((data as typeof candidates) ?? [])
  }

  async function invite(candidateId: string) {
    if (!supabase || !open) return
    const { error: err } = await supabase.from('project_members').insert({
      project_id: open.id, user_id: candidateId, source: 'invite', status: 'pending',
    })
    if (err) setError(formatSupabaseError(err, 'Erro ao convidar (talvez já seja membro ou já tenha convite).'))
    else { setCandidates([]); setInviteSearch(''); await load() }
  }


  async function ensureInstrument(): Promise<boolean> {
    if (!supabase || accountType !== 'artist') return true
    const { data: me } = await supabase.from('profiles').select('instrument').eq('id', userId).single()
    if ((me as { instrument?: string })?.instrument?.trim()) return true
    const answer = window.prompt('O que você toca ou canta neste projeto? (ex.: voz e violão, bateria, baixo, guitarra)')
    if (!answer?.trim()) {
      setError('Conta o que você toca ou canta para entrar no projeto.')
      return false
    }
    const { error } = await supabase.from('profiles').update({ instrument: answer.trim() }).eq('id', userId)
    if (error) { setError(error.message); return false }
    return true
  }

  async function requestJoin() {
    if (!supabase || !open) return
    if (!(await ensureInstrument())) return
    const { error: err } = await supabase.from('project_members').insert({
      project_id: open.id, user_id: userId, source: 'request', status: 'pending',
    })
    if (err) setError(formatSupabaseError(err, 'Erro ao pedir para participar.'))
    else await load()
  }

  async function accept(member: Member) {
    if (!supabase) return
    if (member.user_id === userId && !(await ensureInstrument())) return
    const { error: err } = await supabase.from('project_members')
      .update({ status: 'accepted', updated_at: new Date().toISOString() }).eq('id', member.id)
    if (err) setError(formatSupabaseError(err, 'Erro ao aceitar.'))
    else await load()
  }

  async function removeMember(member: Member) {
    if (!supabase) return
    if (member.user_id !== userId && !window.confirm(`Remover ${member.name} do projeto?`)) return
    const { error: err } = await supabase.from('project_members').delete().eq('id', member.id)
    if (err) setError(formatSupabaseError(err, 'Erro ao remover.'))
    else await load()
  }

  async function sendMessage() {
    if (!supabase || !open || !messageText.trim()) return
    const { error: err } = await supabase.from('project_messages').insert({
      project_id: open.id, sender_id: userId, body: messageText.trim(),
    })
    if (err) setError(formatSupabaseError(err, 'Erro ao enviar a mensagem.'))
    else { setMessageText(''); await loadDetail() }
  }

  async function postAsProject() {
    if (!supabase || !open || !postText.trim()) return
    const { error: err } = await supabase.from('feed_posts').insert({
      author_id: userId, project_id: open.id, kind: 'post', body: postText.trim(),
    })
    if (err) setError(formatSupabaseError(err, 'Erro ao postar como o projeto.'))
    else { setPostText(''); window.alert(`Post publicado no feed como ${open.name}.`) }
  }

  async function createAlbum() {
    if (!supabase || !open || !albumTitle.trim()) return
    const { error: err } = await supabase.from('galleries').insert({
      owner_id: open.owner_id, project_id: open.id, title: albumTitle.trim(),
      description: '', is_private: false, community_id: null,
    })
    if (err) setError(formatSupabaseError(err, 'Erro ao criar o álbum do projeto.'))
    else { setAlbumTitle(''); await loadDetail() }
  }

  if (loading) return <div className="card">Carregando projetos...</div>

  if (open) {
    const projectMembers = members.filter((m) => m.project_id === open.id)
    const accepted = projectMembers.filter((m) => m.status === 'accepted')
    const pending = projectMembers.filter((m) => m.status === 'pending')
    return (
      <div>
        <button type="button" className="secondary" onClick={() => setOpenId(null)}>← Voltar aos projetos</button>
        {error && <p className="error">{error}</p>}
        <section className="card">
          <h2 style={{ marginTop: 0 }}>
            {open.kind === 'venue' ? '🏠' : '🎸'} {open.name}
          </h2>
          <p className="muted">
            {open.kind === 'venue' ? 'Equipe da casa de show' : 'Projeto artístico'}
            {open.city ? ` · 📍 ${open.city}` : ''}{open.styles ? ` · 🎶 ${open.styles}` : ''}
          </p>
          {open.description && <p>{open.description}</p>}
          {isMember && (
            <p>
              <button type="button" onClick={() => onEnterProject(open)}>
                🔀 Usar a conta de {open.name}
              </button>{' '}
              <span className="muted">Você passa a postar, criar álbuns e editar o perfil como o projeto, igual a uma conta de artista compartilhada.</span>
            </p>
          )}
          <h3>Participantes</h3>
          <ul>
            <li>
              <button type="button" className="secondary" onClick={() => onViewProfile(open.owner_id)}>
                {ownerNames[open.owner_id] ?? 'Administrador'}{' '}
                <span className="muted">· administrador (quem criou)</span>
              </button>
            </li>
            {accepted.map((m) => (
              <li key={m.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span>
                  <button type="button" className="secondary" onClick={() => onViewProfile(m.user_id)}>{m.name}</button>{' '}
                  <span className="muted">{TYPE_LABEL[m.account_type ?? ''] ?? ''}{m.instrument ? ` · 🎸 ${m.instrument}` : ''}{m.role === 'admin' ? ' · administrador' : ''}</span>
                </span>
                {(isAdmin || m.user_id === userId) && (
                  <button type="button" className="secondary" onClick={() => void removeMember(m)}>
                    {m.user_id === userId ? 'Sair do projeto' : 'Excluir membro'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!isMember && !myMembership && canJoin && (
            <button type="button" onClick={() => void requestJoin()}>🙋 Pedir para participar</button>
          )}
          {!isMember && myMembership?.status === 'pending' && myMembership.source === 'request' && (
            <p className="muted">⏳ Pedido enviado, aguardando o administrador aceitar.</p>
          )}
          {!isMember && myMembership?.status === 'pending' && myMembership.source === 'invite' && (
            <p>
              Você foi convidado para participar!{' '}
              <button type="button" onClick={() => void accept(myMembership)}>✅ Aceitar convite</button>{' '}
              <button type="button" className="secondary" onClick={() => void removeMember(myMembership)}>Recusar</button>
            </p>
          )}
          {!canJoin && !isMember && (
            <p className="muted">
              {open.kind === 'venue'
                ? 'Na equipe da casa só entram produtores/empresários, junto com a casa.'
                : 'Neste projeto entram artistas e produtores/empresários.'}
            </p>
          )}
        </section>

        {isAdmin && (
          <section className="card">
            <h3 style={{ marginTop: 0 }}>Convidar para o projeto</h3>
            <p className="muted">
              {open.kind === 'venue'
                ? 'Busque um produtor/empresário pelo nome para convidar para a equipe da casa.'
                : 'Busque um artista ou produtor/empresário pelo nome para convidar.'}
            </p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <input value={inviteSearch} onChange={(e) => setInviteSearch(e.target.value)}
                placeholder="Nome do artista ou produtor/empresário" />
              <button type="button" onClick={() => void searchCandidates()}>Buscar</button>
            </div>
            {candidates.map((c) => (
              <p key={c.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span>{c.display_name} <span className="muted">{TYPE_LABEL[c.account_type]}{c.city ? ` · ${c.city}` : ''}</span></span>
                <button type="button" onClick={() => void invite(c.id)}>Convidar</button>
              </p>
            ))}
            {pending.filter((m) => m.source === 'request').length > 0 && (
              <>
                <h3>Pedidos para participar</h3>
                {pending.filter((m) => m.source === 'request').map((m) => (
                  <p key={m.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <span>{m.name} <span className="muted">{TYPE_LABEL[m.account_type ?? '']}</span></span>
                    <span className="row">
                      <button type="button" onClick={() => void accept(m)}>✅ Aceitar</button>
                      <button type="button" className="secondary" onClick={() => void removeMember(m)}>Recusar</button>
                    </span>
                  </p>
                ))}
              </>
            )}
            {pending.filter((m) => m.source === 'invite').length > 0 && (
              <p className="muted">
                Convites aguardando resposta: {pending.filter((m) => m.source === 'invite').map((m) => m.name).join(', ')}
              </p>
            )}
          </section>
        )}

      </div>
    )
  }

  const mine = projects.filter((p) => p.owner_id === userId
    || members.some((m) => m.project_id === p.id && m.user_id === userId && m.status === 'accepted'))
  const invites = members.filter((m) => m.user_id === userId && m.status === 'pending' && m.source === 'invite')
  const requestsToMe = members.filter((m) => m.status === 'pending' && m.source === 'request'
    && projects.some((p) => p.id === m.project_id && p.owner_id === userId))
  const others = projects.filter((p) => !mine.includes(p))

  function projectCard(p: Project) {
    const count = members.filter((m) => m.project_id === p.id && m.status === 'accepted').length + 1
    return (
      <section className="card" key={p.id}>
        <h3 style={{ marginTop: 0 }}>
          <button type="button" onClick={() => void openProjectProfile(p)}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'left' }}
            title={`Ver perfil de ${p.name}`}>
            {p.kind === 'venue' ? '🏠' : '🎸'} {p.name}
          </button>
        </h3>
        <p className="muted">
          {p.kind === 'venue' ? 'Equipe da casa de show' : 'Projeto artístico'}
          {p.city ? ` · 📍 ${p.city}` : ''} · {count} participante{count === 1 ? '' : 's'}
        </p>
        {p.description && <p>{p.description.replace('[procurando-produtor]', '').trim()}</p>}
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {mine.includes(p) && (
            <button type="button" onClick={() => onEnterProject(p)}>🔀 Usar a conta de {p.name}</button>
          )}
          <button type="button" className={mine.includes(p) ? 'secondary' : ''} onClick={() => setOpenId(p.id)}>Abrir projeto</button>
        </div>
      </section>
    )
  }

  async function openProjectProfile(project: Project) {
    setProfileProjectId(project.id)
    setProfileAlbums([])
    if (!supabase) return
    const { data } = await supabase.from('galleries').select('*')
      .eq('project_id', project.id).order('created_at', { ascending: false })
    setProfileAlbums((data as Gallery[]) ?? [])
  }

  const profileProject = projects.find((p) => p.id === profileProjectId) ?? null
  if (profileProject) {
    const participants = members.filter((m) => m.project_id === profileProject.id && m.status === 'accepted')
    return (
      <div>
        <button type="button" className="secondary" onClick={() => setProfileProjectId(null)}>← Voltar aos projetos</button>
        <section className="card" style={{ marginTop: 12 }}>
          <div className="row" style={{ alignItems: 'center', gap: 12 }}>
            {profileProject.avatar_path ? (
              <img className="avatar-lg" src={resolveImageUrl('album-tracks', profileProject.avatar_path) ?? ''} alt={profileProject.name} />
            ) : (
              <span className="avatar-lg demo-avatar-fallback">{profileProject.name.slice(0, 1).toUpperCase()}</span>
            )}
            <div>
              <h2 style={{ margin: 0 }}>{profileProject.kind === 'venue' ? '🏠' : '🎸'} {profileProject.name}</h2>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                {profileProject.kind === 'venue' ? 'Casa de show' : 'Projeto artístico'}
                {profileProject.city ? ` · 📍 ${profileProject.city}` : ''}
                {profileProject.styles ? ` · 🎶 ${profileProject.styles}` : ''}
              </p>
            </div>
          </div>
          {profileProject.description && (
            <p>{profileProject.description.replace('[procurando-produtor]', '').trim()}</p>
          )}
          <h3>Participantes</h3>
          <ul>
            <li>
              <button type="button" className="secondary" onClick={() => onViewProfile(profileProject.owner_id)}>
                {ownerNames[profileProject.owner_id] ?? 'Administrador'} <span className="muted">· administrador (quem criou)</span>
              </button>
            </li>
            {participants.map((m) => (
              <li key={m.id}>
                <button type="button" className="secondary" onClick={() => onViewProfile(m.user_id)}>{m.name}</button>{' '}
                <span className="muted">{TYPE_LABEL[m.account_type ?? ''] ?? ''}{m.instrument ? ` · 🎸 ${m.instrument}` : ''}</span>
              </li>
            ))}
          </ul>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="button" onClick={() => { setProfileProjectId(null); setOpenId(profileProject.id) }}>Abrir projeto</button>
            {profileProject.kind === 'venue' && (
              <HouseProducerButton userId={userId} profileId={profileProject.owner_id}
                profileName={profileProject.name} profileType="contractor" />
            )}
          </div>
        </section>
        {profileProject.kind === 'artist' && (
          <>
            <h3>Álbuns de {profileProject.name}</h3>
            {profileAlbums.length === 0 ? (
              <p className="muted">Este projeto ainda não tem álbuns.</p>
            ) : profileAlbums.map((album) => (
              <section className="card" key={album.id}>
                <strong>💿 {album.title}</strong>
                {album.release_year ? <span className="muted"> ({album.release_year})</span> : ''}
                {album.description && <p className="muted">{album.description}</p>}
              </section>
            ))}
          </>
        )}
      </div>
    )
  }

  const myTeam = projects.find((p) => p.owner_id === userId && p.kind === 'venue')
  const isSeeking = seeking ?? Boolean(myTeam && (myTeam.description ?? '').includes('[procurando-produtor]'))

  async function loadProducers() {
    if (!supabase) return
    const { data } = await supabase.from('profiles')
      .select('id, display_name, avatar_url, bio, city, styles')
      .eq('account_type', 'producer').neq('id', userId)
      .order('display_name', { ascending: true })
    setProducers((data as typeof producers) ?? [])
    setShowProducers(true)
  }

  async function setSeekingProducer(value: boolean) {
    if (!supabase) return
    setSeeking(value); setError('')
    const marker = '[procurando-produtor]'
    if (myTeam) {
      const desc = (myTeam.description ?? '').replace(marker, '').trim()
      const { error } = await supabase.from('projects')
        .update({ description: value ? `${marker} ${desc}`.trim() : desc }).eq('id', myTeam.id)
      if (error) setError(error.message)
      else void load()
    } else if (value) {
      const { data: me } = await supabase.from('profiles').select('display_name, city').eq('id', userId).single()
      const { error } = await supabase.from('projects').insert({
        owner_id: userId, kind: 'venue',
        name: (me as { display_name?: string })?.display_name || 'Minha casa',
        description: `${marker} Equipe da casa`,
        city: (me as { city?: string })?.city || '',
      })
      if (error) setError(error.message)
      else void load()
    }
  }

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {requestsToMe.length > 0 && (
        <section className="card">
          <h3 style={{ marginTop: 0 }}>🙋 Pedidos para participar</h3>
          {requestsToMe.map((m) => {
            const project = projects.find((p) => p.id === m.project_id)
            return (
              <div key={m.id} style={{ marginBottom: 12 }}>
                <p style={{ margin: '0 0 8px' }}>
                  <button type="button" className="secondary" onClick={() => onViewProfile(m.user_id)}>{m.name}</button>{' '}
                  <span className="muted">
                    {TYPE_LABEL[m.account_type ?? ''] ?? ''} quer{' '}
                    {project?.kind === 'venue'
                      ? `produzir os eventos de ${project.name} e participar do perfil da casa`
                      : `participar de ${project?.name ?? 'seu projeto'}`}
                  </span>
                </p>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => void accept(m)}>✅ Aceitar</button>
                  <button type="button" className="secondary" onClick={() => void removeMember(m)}>Recusar</button>
                </div>
              </div>
            )
          })}
        </section>
      )}
      {invites.length > 0 && (
        <section className="card">
          <h3 style={{ marginTop: 0 }}>📩 Convites para você</h3>
          {invites.map((m) => {
            const p = projects.find((pr) => pr.id === m.project_id)
            return p ? (
              <p key={m.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span>{p.kind === 'venue' ? '🏠' : '🎸'} <strong>{p.name}</strong></span>
                <button type="button" onClick={() => setOpenId(p.id)}>Ver convite</button>
              </p>
            ) : null
          })}
        </section>
      )}

      {mine.length > 0 && <h3>Meus projetos</h3>}
      {mine.map(projectCard)}
      {others.length > 0 && <h3>Descobrir projetos</h3>}
      {others.map(projectCard)}
      {accountType === 'contractor' ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>🎛️ Produtor/empresário da casa</h2>
          <p className="muted">
            Você está procurando um produtor/empresário para produzir os eventos da casa
            e participar do perfil dela junto com você?
          </p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="button" className={isSeeking ? '' : 'secondary'}
              onClick={() => void setSeekingProducer(true)}>✅ Sim, estou procurando</button>
            {isSeeking && (
              <button type="button" onClick={() => void loadProducers()}>🔎 Buscar</button>
            )}
            <button type="button" className={!isSeeking ? '' : 'secondary'}
              onClick={() => void setSeekingProducer(false)}>Não estou procurando</button>
          </div>
          <p className="muted">
            {isSeeking
              ? 'Sua casa aparece para os produtores/empresários como procurando produtor. Toque em Buscar para ver todos e convidar quem você quiser.'
              : 'Mesmo assim, produtores/empresários sempre veem o botão para solicitar produzir os eventos da sua casa.'}
          </p>
          {showProducers && (
            <>
              <h3>Produtores/empresários</h3>
              {producers.length === 0 ? (
                <p className="muted">Nenhum produtor/empresário cadastrado ainda.</p>
              ) : producers.map((producer) => (
                <div key={producer.id} className="card">
                  <UserChip userId={producer.id} name={producer.display_name || 'Produtor/empresário'}
                    avatarUrl={producer.avatar_url}
                    subtitle={[producer.city ? `📍 ${producer.city}` : '', producer.styles ?? '', producer.bio ?? '']
                      .filter(Boolean).join(' · ') || undefined}
                    onViewProfile={onViewProfile} />
                  <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                    <HouseProducerButton userId={userId} profileId={producer.id}
                      profileName={producer.display_name || 'Produtor/empresário'} profileType="producer" />
                    <button type="button" className="secondary" onClick={() => onViewProfile(producer.id)}>Ver perfil</button>
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      ) : (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>🎸 Projetos</h2>
          <p className="muted">
            Bandas e projetos solo com músicos. Membros administram o
            perfil juntos, postam como o projeto e conversam no chat do grupo.
          </p>
          {accountType !== 'producer' ? (
            <>
              <h3>Criar um projeto artístico</h3>
              <input value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Nome da banda/projeto (ex.: Mr Severin)" />
              <textarea value={description} onChange={(e) => setDescription(e.target.value)}
                placeholder="Sobre o projeto" />
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Cidade" />
                <input value={styles} onChange={(e) => setStyles(e.target.value)} placeholder="Estilos" />
              </div>
              <button type="button" onClick={() => void createProject()}>Criar projeto</button>
              <p className="muted">Depois de criar, convide outros artistas e produtores/empresários para participar.</p>
            </>
          ) : (
            <p className="muted">
              Como produtor/empresário, você participa de projetos de banda e das casas de show:
              peça para entrar num projeto ou aceite um convite. Nas casas, o botão
              “Quero produzir os eventos desta casa” aparece no perfil delas.
            </p>
          )}
        </section>
      )}

      {projects.length === 0 && <p className="muted">Nenhum projeto ainda. Crie o primeiro!</p>}
    </div>
  )
}


/** Perfil da conta do projeto, editável por qualquer participante. */
export function ProjectProfile({ project, userId, onSaved }: {
  project: Project
  userId: string
  onSaved: (p: Project) => void
}) {
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description)
  const [city, setCity] = useState(project.city)
  const [styles, setStyles] = useState(project.styles)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const avatarSrc = resolveImageUrl('album-tracks', project.avatar_path)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    const { data, error: err } = await supabase.from('projects')
      .update({ name: name.trim(), description: description.trim(), city: city.trim(), styles: styles.trim() })
      .eq('id', project.id).select('*').single()
    if (err) setError(formatSupabaseError(err, 'Erro ao salvar o perfil do projeto.'))
    else { onSaved(data as Project); setInfo('Perfil do projeto atualizado.') }
  }

  async function uploadAvatar(file: File) {
    if (!supabase) return
    const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, '-')
    const path = `${userId}/projetos/${project.id}-${Date.now()}-${safe}`
    const { error: upErr } = await supabase.storage.from('album-tracks').upload(path, file)
    if (upErr) { setError(formatSupabaseError(upErr, 'Erro ao enviar a foto.')); return }
    const { data, error: err } = await supabase.from('projects')
      .update({ avatar_path: path }).eq('id', project.id).select('*').single()
    if (err) setError(formatSupabaseError(err, 'Erro ao salvar a foto.'))
    else { onSaved(data as Project); setInfo('Foto do projeto atualizada.') }
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>
        {project.kind === 'venue' ? '🏠' : '🎸'} Perfil de {project.name}
      </h2>
      <p className="muted">Esta é a conta compartilhada do projeto: todos os participantes podem editar, postar no feed e criar álbuns como {project.name}.</p>
      {error && <div className="error">{error}</div>}
      {info && <div className="notice">{info}</div>}
      <div className="row">
        {avatarSrc ? <img className="avatar" src={avatarSrc} alt="Foto do projeto" /> : <div className="avatar" />}
        <div>
          <label>Foto do projeto</label>
          <input type="file" accept="image/*" onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void uploadAvatar(f)
          }} />
        </div>
      </div>
      <form onSubmit={save}>
        <label>Nome do projeto</label>
        <input value={name} onChange={(e) => setName(e.target.value)} required />
        <label>Descrição</label>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        <label>Cidade</label>
        <input value={city} onChange={(e) => setCity(e.target.value)} />
        <label>Estilos</label>
        <input value={styles} onChange={(e) => setStyles(e.target.value)} />
        <button type="submit">Salvar perfil do projeto</button>
      </form>
    </div>
  )
}
