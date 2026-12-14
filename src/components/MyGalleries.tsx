import { useEffect, useState } from 'react'
import { randomToken, sha256, supabase } from '../lib/supabase'
import { sortTracks, type Gallery, type Photo, type Share } from '../lib/types'
import AlbumPlayer from './AlbumPlayer'
import AlbumLikeButton from './AlbumLikeButton'
import PhotoUpload from './PhotoUpload'
import AlbumCoverUpload, { AlbumCoverImage } from './AlbumCover'
import ShareAlbumButton from './ShareAlbumButton'

function ShareManager({ gallery }: { gallery: Gallery }) {
  const [shares, setShares] = useState<Share[]>([])
  const [password, setPassword] = useState('')
  const [days, setDays] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  async function load() {
    if (!supabase) return
    const { data } = await supabase.from('shares').select('*').eq('gallery_id', gallery.id).order('created_at', { ascending: false })
    setShares((data as Share[]) ?? [])
  }
  useEffect(() => { void load() }, [gallery.id])

  async function createShare() {
    setError('')
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const token = randomToken()
      const expires_at = days ? new Date(Date.now() + Number(days) * 86400000).toISOString() : null
      const { error } = await supabase.from('shares').insert({
        gallery_id: gallery.id,
        owner_id: gallery.owner_id,
        token,
        password_hash: password ? await sha256(password) : null,
        expires_at,
      })
      if (error) throw error
      setPassword('')
      setDays('')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar o link.')
    }
  }

  async function deleteShare(id: string) {
    if (!supabase) return
    await supabase.from('shares').delete().eq('id', id)
    await load()
  }

  return (
    <div className="card">
      <h3>Links de compartilhamento (opcional)</h3>
      <p className="muted">Quem tiver o link ouve o álbum mesmo sem conta no site. Apague o link para revogar.</p>
      {error && <div className="error">{error}</div>}
      <label>Senha (opcional)</label>
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Deixe vazio para link sem senha" />
      <label>Expira em quantos dias? (opcional)</label>
      <input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} placeholder="Ex.: 7" />
      <button onClick={() => void createShare()}>Criar link</button>
      {shares.map((s) => {
        const link = `${window.location.origin}${window.location.pathname}?share=${s.token}`
        return (
          <div key={s.id} className="card" style={{ marginTop: 10 }}>
            <div style={{ wordBreak: 'break-all' }}>{link}</div>
            <p className="muted">
              {s.password_hash ? 'Com senha · ' : 'Sem senha · '}
              {s.expires_at ? `Expira em ${new Date(s.expires_at).toLocaleDateString('pt-BR')}` : 'Sem prazo'}
            </p>
            <div className="row">
              <button className="secondary" onClick={() => { void navigator.clipboard.writeText(link); setCopied(s.id) }}>
                {copied === s.id ? 'Copiado!' : 'Copiar link'}
              </button>
              <button className="danger" onClick={() => void deleteShare(s.id)}>Revogar link</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function GalleryDetail({ gallery: initialGallery, userId, onBack }: { gallery: Gallery; userId: string; onBack: () => void }) {
  const [gallery, setGallery] = useState(initialGallery)
  const [year, setYear] = useState(initialGallery.release_year ? String(initialGallery.release_year) : '')
  const [myCommunities, setMyCommunities] = useState<{ id: string; name: string }[]>([])
  const [communityChoice, setCommunityChoice] = useState(initialGallery.community_id ?? '')
  const [communityInfo, setCommunityInfo] = useState('')
  const [myProjects, setMyProjects] = useState<{ id: string; name: string }[]>([])
  const [projectChoice, setProjectChoice] = useState(initialGallery.project_id ?? '')
  const [projectInfo, setProjectInfo] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [error, setError] = useState('')

  async function load() {
    if (!supabase) return
    const { data, error } = await supabase.from('photos').select('*').eq('gallery_id', gallery.id).order('created_at', { ascending: true })
    if (error) setError(error.message)
    setPhotos(sortTracks((data as Photo[]) ?? []))
    const [{ data: allCommunities }, { data: memberships }] = await Promise.all([
      supabase.from('communities').select('id, name'),
      supabase.from('community_members').select('community_id').eq('user_id', userId),
    ])
    const mine = new Set(((memberships ?? []) as { community_id: string }[]).map((m) => m.community_id))
    setMyCommunities(((allCommunities ?? []) as { id: string; name: string }[]).filter((c) => mine.has(c.id)))
    const [{ data: ownedProjects }, { data: projectMemberships }] = await Promise.all([
      supabase.from('projects').select('id, name').eq('owner_id', userId).eq('kind', 'artist'),
      supabase.from('project_members').select('project_id').eq('user_id', userId).eq('status', 'accepted'),
    ])
    const memberIds = ((projectMemberships ?? []) as { project_id: string }[]).map((m) => m.project_id)
    const { data: memberProjects } = memberIds.length
      ? await supabase.from('projects').select('id, name').in('id', memberIds).eq('kind', 'artist')
      : { data: [] }
    const all = [...((ownedProjects ?? []) as { id: string; name: string }[]),
      ...((memberProjects ?? []) as { id: string; name: string }[])]
    setMyProjects([...new Map(all.map((p) => [p.id, p])).values()])
  }
  useEffect(() => { void load() }, [gallery.id])

  async function reorderTracks(next: Photo[]) {
    setPhotos(next)
    if (!supabase) return
    for (let i = 0; i < next.length; i += 1) {
      const { error } = await supabase.from('photos').update({ track_order: i + 1 }).eq('id', next[i].id)
      if (error) { setError(error.message); break }
    }
    await load()
  }

  async function deletePhoto(photo: Photo) {
    if (!confirm(`Excluir a música "${photo.caption || 'esta faixa'}" do álbum?`)) return
    if (!supabase) return
    // Faixas de demonstração guardam uma URL externa em
    // storage_path — não há arquivo no Storage para apagar nesse caso.
    if (!photo.storage_path.startsWith('http://') && !photo.storage_path.startsWith('https://')) {
      await supabase.storage.from('album-tracks').remove([photo.storage_path])
    }
    await supabase.from('photos').delete().eq('id', photo.id)
    await load()
  }

  return (
    <div>
      <button className="secondary" onClick={onBack}>← Voltar para meus álbuns</button>
      <h2>🎧 {gallery.title}{gallery.release_year ? ` (${gallery.release_year})` : ''}</h2>
      <p className="muted">{gallery.description || 'Sem descrição.'} · 🌐 Público — qualquer pessoa logada ouve e pode curtir.</p>
      {error && <div className="error">{error}</div>}
      <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
        <AlbumLikeButton albumId={gallery.id} userId={userId} />
        <ShareAlbumButton albumId={gallery.id} albumTitle={gallery.title} userId={userId} projectId={gallery.project_id} />
      </div>
      <AlbumCoverUpload gallery={gallery} onChanged={(cover_path) => setGallery({ ...gallery, cover_path })} />
      <PhotoUpload gallery={gallery} onUploaded={load} />
      <AlbumPlayer
        tracks={photos}
        userId={userId}
        albumId={gallery.id}
        albumTitle={gallery.title}
        ownerId={gallery.owner_id}
        onDeleteTrack={deletePhoto}
        coverPath={gallery.cover_path}
        onReorderTracks={reorderTracks}
      />
      <details className="card">
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>⚙️ Configurações do álbum (ano, comunidade, projeto)</summary>
        <div style={{ marginTop: 12 }}>
      <div className="card">
        <label>Ano do álbum</label>
        <div className="row">
          <input type="number" min={1900} max={2100} value={year} onChange={(e) => setYear(e.target.value)} placeholder="Ex.: 2026" style={{ maxWidth: 160 }} />
          <button type="button" onClick={() => void (async () => {
            if (!supabase) return
            const release_year = year ? Number(year) : null
            const { error } = await supabase.from('galleries').update({ release_year }).eq('id', gallery.id)
            if (error) setError(error.message)
            else setGallery({ ...gallery, release_year })
          })()}>Salvar ano</button>
        </div>
      </div>
      <div className="card">
        <label>Comunidade deste álbum</label>
        <p className="muted">Inclua o álbum numa comunidade que você participa — ele passa a aparecer lá dentro também.</p>
        {communityInfo && <div className="notice">{communityInfo}</div>}
        <div className="row">
          <select value={communityChoice} onChange={(e) => setCommunityChoice(e.target.value)} style={{ flex: 1 }}>
            <option value="">Sem comunidade</option>
            {myCommunities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button type="button" onClick={() => void (async () => {
            if (!supabase) return
            const community_id = communityChoice || null
            const { error } = await supabase.from('galleries').update({ community_id }).eq('id', gallery.id)
            if (error) setError(error.message)
            else {
              setGallery({ ...gallery, community_id })
              setCommunityInfo(community_id ? 'Álbum incluído na comunidade!' : 'Álbum retirado da comunidade.')
            }
          })()}>Salvar comunidade</button>
        </div>
        {myCommunities.length === 0 && (
          <p className="muted">Você ainda não participa de nenhuma comunidade — entre em uma na aba Comunidades.</p>
        )}
      </div>
      <div className="card">
        <label>Projeto deste álbum</label>
        <p className="muted">Ligue o álbum a um projeto/banda seu — ele passa a aparecer no perfil do projeto.</p>
        {projectInfo && <div className="notice">{projectInfo}</div>}
        <div className="row">
          <select value={projectChoice} onChange={(e) => setProjectChoice(e.target.value)} style={{ flex: 1 }}>
            <option value="">Sem projeto (álbum pessoal)</option>
            {myProjects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button type="button" onClick={() => void (async () => {
            if (!supabase) return
            const project_id = projectChoice || null
            const { error } = await supabase.from('galleries').update({ project_id }).eq('id', gallery.id)
            if (error) setError(error.message)
            else {
              setGallery({ ...gallery, project_id })
              setProjectInfo(project_id ? 'Álbum ligado ao projeto! Ele já aparece no perfil dele.' : 'Álbum desligado do projeto.')
            }
          })()}>Salvar projeto</button>
        </div>
        {myProjects.length === 0 && (
          <p className="muted">Você ainda não tem projeto — crie um na aba 🎸 Projetos.</p>
        )}
      </div>
        </div>
      </details>
      <ShareManager gallery={gallery} />
    </div>
  )
}

export default function MyGalleries({ userId, project }: { userId: string; project?: { id: string; name: string; owner_id: string } | null }) {
  const [galleries, setGalleries] = useState<Gallery[]>([])
  const [selected, setSelected] = useState<Gallery | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [year, setYear] = useState('')
  const [error, setError] = useState('')
  // Comunidades de que sou membro — dá para criar o álbum dentro de uma
  // delas (só membros criam álbum numa comunidade; o RLS garante isso).
  const [myCommunities, setMyCommunities] = useState<{ id: string; name: string }[]>([])
  const [communityId, setCommunityId] = useState('')
  const [communityNames, setCommunityNames] = useState<Record<string, string>>({})

  async function load() {
    if (!supabase) return
    const query = supabase.from('galleries').select('*').order('created_at', { ascending: false })
    const { data } = project ? await query.eq('project_id', project.id) : await query.eq('owner_id', userId).is('project_id', null)
    setGalleries((data as Gallery[]) ?? [])
    const { data: allCommunities } = await supabase.from('communities').select('id, name')
    setCommunityNames(Object.fromEntries(((allCommunities ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name])))
    const { data: memberships } = await supabase.from('community_members').select('community_id').eq('user_id', userId)
    const mine = new Set(((memberships ?? []) as { community_id: string }[]).map((m) => m.community_id))
    setMyCommunities(((allCommunities ?? []) as { id: string; name: string }[]).filter((c) => mine.has(c.id)))
  }
  useEffect(() => { void load() }, [userId, project?.id])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const { error } = await supabase.from('galleries').insert({ owner_id: project ? project.owner_id : userId, project_id: project?.id ?? null, title: title.trim(), description: description.trim(), is_private: false, community_id: communityId || null, release_year: year ? Number(year) : null })
      if (error) throw error
      setTitle('')
      setDescription('')
      setYear('')
      setCommunityId('')
      await load()
    } catch (err) {
      // Mostra o erro real do Supabase (mensagem + código) em vez da
      // mensagem genérica: o erro do Supabase não é instanceof Error,
      // então o fallback antigo escondia o motivo (ex.: RLS, FK).
      console.error('Erro ao criar álbum:', err)
      const anyErr = err as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown } | null
      const msg = anyErr && typeof anyErr.message === 'string' && anyErr.message ? anyErr.message : 'Erro ao criar o álbum.'
      const code = anyErr && typeof anyErr.code === 'string' && anyErr.code ? ` (código ${anyErr.code})` : ''
      const details = anyErr && typeof anyErr.details === 'string' && anyErr.details ? ` — ${anyErr.details}` : ''
      setError(`${msg}${code}${details}`)
    }
  }

  async function removeGallery(g: Gallery) {
    if (!confirm(`Excluir o álbum "${g.title}" e todas as músicas dele?`)) return
    if (!supabase) return
    await supabase.from('galleries').delete().eq('id', g.id)
    await load()
  }

  if (selected) return <GalleryDetail gallery={selected} userId={userId} onBack={() => { setSelected(null); void load() }} />

  return (
    <div>
      <div className="card">
        <h2>{project ? `Álbuns de ${project.name}` : 'Criar álbum'}</h2>
        <p className="muted">Todo álbum é público: qualquer pessoa logada ouve as músicas e pode curtir o álbum.</p>
        {error && <div className="error">{error}</div>}
        <form onSubmit={create}>
          <label>Título</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Ex.: Retrato" />
          <label>Descrição</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="O que tem nesso álbum?" />
          <label>Ano do álbum</label>
          <input type="number" min={1900} max={2100} value={year} onChange={(e) => setYear(e.target.value)} placeholder="Ex.: 2026" />
          <label>Comunidade (opcional — só as que você é membro)</label>
          <select value={communityId} onChange={(e) => setCommunityId(e.target.value)}>
            <option value="">Nenhuma — álbum pessoal</option>
            {myCommunities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button type="submit">Criar álbum</button>
        </form>
      </div>
      <h2>Meus álbuns</h2>
      {galleries.length === 0 ? (
        <p className="muted">Você ainda não tem álbuns. Crie o primeiro acima.</p>
      ) : (
        galleries.map((g) => (
          <div key={g.id} className="card">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <AlbumCoverImage coverPath={g.cover_path} title={g.title} size={72} />
              <div style={{ flex: 1 }}>
                <strong>{g.title}</strong>{g.release_year ? <span className="muted"> ({g.release_year})</span> : ''} <span className="badge ok">🌐 Público</span>
                {g.community_id && communityNames[g.community_id] && (
                  <span className="badge" style={{ marginLeft: 6 }}>Comunidade: {communityNames[g.community_id]}</span>
                )}
                <p className="muted">{g.description || 'Sem descrição.'}</p>
                <span className="row" style={{ flexWrap: 'wrap' }}>
                  <AlbumLikeButton albumId={g.id} userId={userId} />
                  <ShareAlbumButton albumId={g.id} albumTitle={g.title} userId={userId} projectId={g.project_id} />
                </span>
              </div>
              <div className="row">
                <button onClick={() => setSelected(g)}>Abrir</button>
                <button className="danger" onClick={() => void removeGallery(g)}>Excluir</button>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  )
}
