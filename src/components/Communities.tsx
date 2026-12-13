import { useEffect, useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { PROFILE_PUBLIC_COLUMNS, sortTracks, type Community, type DiscoverGallery, type Gallery, type Photo, type Profile } from '../lib/types'
import AlbumPlayer from './AlbumPlayer'
import AlbumLikeButton from './AlbumLikeButton'
import ShareAlbumButton from './ShareAlbumButton'
import AlbumCoverUpload, { AlbumCoverImage } from './AlbumCover'
import PhotoUpload from './PhotoUpload'
import ReportButton from './ReportButton'

/**
 * Aba Comunidades.
 *
 * Regra (ver README e supabase/schema.sql): qualquer usuário logado pode
 * criar uma comunidade com nome e tema livres, e pode entrar/sair de
 * qualquer comunidade sem aprovação. Só quem é MEMBRO pode criar álbum
 * dentro dela — e o álbum é público, como todos os álbuns do site:
 * qualquer pessoa logada ouve e pode curtir.
 */
export default function Communities({ userId, onViewProfile }: { userId: string; onViewProfile?: (ownerId: string) => void }) {
  const [communities, setCommunities] = useState<Community[]>([])
  const [myProfile, setMyProfile] = useState<Profile | null>(null)
  const [selected, setSelected] = useState<Community | null>(null)
  const [name, setName] = useState('')
  const [theme, setTheme] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  // Álbuns da comunidade aberta (Descobrir + as minhas nela).
  const [items, setItems] = useState<DiscoverGallery[]>([])
  const [openGallery, setOpenGallery] = useState<Gallery | null>(null)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [gTitle, setGTitle] = useState('')
  const [gDescription, setGDescription] = useState('')
  // Navegação: busca, filtro (todas / que participo / que criei) e
  // formulários recolhidos, para a lista ficar limpa.
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'member' | 'mine'>('all')
  const [showCreate, setShowCreate] = useState(false)
  const [showCreateGallery, setShowCreateGallery] = useState(false)
  const [members, setMembers] = useState<{ id: string; display_name: string; avatar_url: string | null }[]>([])

  async function loadCommunities() {
    if (!supabase) return
    const { data: prof } = await supabase.from('profiles').select(PROFILE_PUBLIC_COLUMNS).eq('id', userId).single()
    if (prof) setMyProfile(prof as Profile)
    const { data: rows } = await supabase.from('communities').select('*').order('created_at', { ascending: false })
    const list = (rows ?? []) as Community[]
    if (list.length === 0) { setCommunities([]); return }
    const creatorIds = [...new Set(list.map((c) => c.creator_id))]
    const { data: creators } = await supabase.from('profiles').select('id, display_name, avatar_url').in('id', creatorIds)
    const creatorMap = new Map((creators ?? []).map((p: { id: string; display_name: string; avatar_url: string | null }) => [p.id, p]))
    const { data: members } = await supabase.from('community_members').select('community_id, user_id')
    const memberCount = new Map<string, number>()
    const myMemberships = new Set<string>()
    for (const m of (members ?? []) as { community_id: string; user_id: string }[]) {
      memberCount.set(m.community_id, (memberCount.get(m.community_id) ?? 0) + 1)
      if (m.user_id === userId) myMemberships.add(m.community_id)
    }
    // Quantidade de álbuns por comunidade: títulos do Descobrir
    // (álbuns de outros) + as meus álbuns nessa comunidade.
    const { data: disc } = await supabase.rpc('discover_galleries')
    const { data: mine } = await supabase.from('galleries').select('id, community_id').eq('owner_id', userId)
    const galleryCount = new Map<string, number>()
    for (const g of ((disc ?? []) as DiscoverGallery[])) {
      if (g.community_id) galleryCount.set(g.community_id, (galleryCount.get(g.community_id) ?? 0) + 1)
    }
    for (const g of ((mine ?? []) as { id: string; community_id: string | null }[])) {
      if (g.community_id) galleryCount.set(g.community_id, (galleryCount.get(g.community_id) ?? 0) + 1)
    }
    setCommunities(list.map((c) => ({
      ...c,
      creator_name: creatorMap.get(c.creator_id)?.display_name ?? '',
      creator_avatar_url: creatorMap.get(c.creator_id)?.avatar_url ?? null,
      member_count: memberCount.get(c.id) ?? 0,
      gallery_count: galleryCount.get(c.id) ?? 0,
      is_member: myMemberships.has(c.id),
    })))
  }

  useEffect(() => { void loadCommunities() }, [])

  async function loadCommunityGalleries(communityId: string) {
    if (!supabase) return
    const { data: disc } = await supabase.rpc('discover_galleries')
    const fromOthers = ((disc ?? []) as DiscoverGallery[]).filter((g) => g.community_id === communityId)
    // Minhas álbuns nessa comunidade (o Descobrir só lista as dos outros).
    const { data: mine } = await supabase.from('galleries').select('*').eq('owner_id', userId).eq('community_id', communityId).order('created_at', { ascending: false })
    const mineAsDiscover: DiscoverGallery[] = ((mine ?? []) as Gallery[]).map((g) => ({
      gallery_id: g.id,
      title: g.title,
      description: g.description,
      owner_id: g.owner_id,
      owner_name: myProfile?.display_name || 'Você',
      owner_avatar_url: myProfile?.avatar_url ?? null,
      owner_bio: myProfile?.bio ?? '',
      created_at: g.created_at,
      community_id: g.community_id,
      community_name: selected?.name ?? null,
      cover_path: g.cover_path ?? null,
      release_year: g.release_year ?? null,
    }))
    setItems([...mineAsDiscover, ...fromOthers])
  }

  useEffect(() => {
    if (selected) {
      void loadCommunityGalleries(selected.id)
      void (async () => {
        if (!supabase) return
        const { data: rows } = await supabase
          .from('community_members').select('user_id').eq('community_id', selected.id)
        const ids = ((rows as { user_id: string }[]) ?? []).map((r) => r.user_id)
        if (!ids.length) { setMembers([]); return }
        const { data: profiles } = await supabase
          .from('profiles').select('id, display_name, avatar_url').in('id', ids)
        setMembers((profiles as { id: string; display_name: string; avatar_url: string | null }[]) ?? [])
      })()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id])

  async function createCommunity(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setInfo('')
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const { data, error } = await supabase.from('communities').insert({
        creator_id: userId,
        name: name.trim(),
        theme: theme.trim(),
        description: description.trim(),
      }).select().single()
      if (error) throw error
      // O criador já entra como membro da comunidade que criou.
      await supabase.from('community_members').insert({ community_id: (data as Community).id, user_id: userId })
      setName('')
      setTheme('')
      setDescription('')
      setInfo('Comunidade criada! Você já é membro dela.')
      await loadCommunities()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar a comunidade.')
    }
  }

  async function joinCommunity(c: Community) {
    if (!supabase) return
    const { error } = await supabase.from('community_members').insert({ community_id: c.id, user_id: userId })
    if (error) setError(error.message)
    else { setInfo(`Você entrou na comunidade "${c.name}".`); await loadCommunities() }
  }

  async function leaveCommunity(c: Community) {
    if (!supabase) return
    const { error } = await supabase.from('community_members').delete().eq('community_id', c.id).eq('user_id', userId)
    if (error) setError(error.message)
    else { setInfo(`Você saiu da comunidade "${c.name}".`); await loadCommunities() }
  }

  async function deleteCommunity(c: Community) {
    if (!confirm(`Excluir a comunidade "${c.name}"? Os álbuns dela viram álbuns pessoais, sem apagar as músicas.`)) return
    if (!supabase) return
    await supabase.from('communities').delete().eq('id', c.id)
    setSelected(null)
    await loadCommunities()
  }

  async function createGalleryInCommunity(e: React.FormEvent) {
    e.preventDefault()
    if (!selected || !supabase) return
    setError('')
    try {
      const { error } = await supabase.from('galleries').insert({
        owner_id: userId,
        title: gTitle.trim(),
        description: gDescription.trim(),
        is_private: false,
        community_id: selected.id,
      })
      if (error) throw error
      setGTitle('')
      setGDescription('')
      setInfo('Álbum criado na comunidade! Ele é público, como todos os álbuns do site.')
      await loadCommunityGalleries(selected.id)
      await loadCommunities()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar o álbum.')
    }
  }

  async function deletePhoto(photo: Photo) {
    if (!confirm(`Excluir a música "${photo.caption || 'esta faixa'}" do álbum?`)) return
    if (!supabase) return
    if (!photo.storage_path.startsWith('http://') && !photo.storage_path.startsWith('https://')) {
      await supabase.storage.from('album-tracks').remove([photo.storage_path])
    }
    await supabase.from('photos').delete().eq('id', photo.id)
    if (openGallery) await openAlbum({ gallery_id: openGallery.id } as DiscoverGallery)
  }

  async function reorderTracks(next: Photo[]) {
    setPhotos(next)
    if (!supabase) return
    for (let i = 0; i < next.length; i += 1) {
      await supabase.from('photos').update({ track_order: i + 1 }).eq('id', next[i].id)
    }
    if (openGallery) await openAlbum({ gallery_id: openGallery.id } as DiscoverGallery)
  }

  async function openAlbum(item: DiscoverGallery) {
    if (!supabase) return
    const { data: g } = await supabase.from('galleries').select('*').eq('id', item.gallery_id).single()
    if (!g) { setError('Não consegui abrir este álbum.'); return }
    setOpenGallery(g as Gallery)
    const { data } = await supabase.from('photos').select('*').eq('gallery_id', item.gallery_id).order('created_at', { ascending: true })
    setPhotos(sortTracks((data as Photo[]) ?? []))
  }

  if (openGallery) {
    return (
      <div>
        <button className="secondary" onClick={() => { setOpenGallery(null); if (selected) void loadCommunityGalleries(selected.id) }}>← Voltar para a comunidade</button>
        <h2>{openGallery.title}{openGallery.release_year ? ` (${openGallery.release_year})` : ''}</h2>
        <p className="muted">{openGallery.description}</p>
        {openGallery.owner_id === userId && (
          <>
            <AlbumCoverUpload gallery={openGallery} onChanged={(cover_path) => setOpenGallery({ ...openGallery, cover_path })} />
            <PhotoUpload gallery={openGallery} onUploaded={() => openAlbum({ gallery_id: openGallery.id } as DiscoverGallery)} />
          </>
        )}
        <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
          <AlbumLikeButton albumId={openGallery.id} userId={userId} />
          <ShareAlbumButton albumId={openGallery.id} albumTitle={openGallery.title} userId={userId} projectId={openGallery.project_id} />
          {openGallery.owner_id !== userId && (
            <ReportButton galleryId={openGallery.id} galleryTitle={openGallery.title} ownerId={openGallery.owner_id} userId={userId} />
          )}
        </div>
        <AlbumPlayer
          tracks={photos}
          userId={userId}
          albumId={openGallery.id}
          albumTitle={openGallery.title}
          ownerId={openGallery.owner_id}
          onDeleteTrack={openGallery.owner_id === userId ? deletePhoto : undefined}
          coverPath={openGallery.cover_path}
          onReorderTracks={openGallery.owner_id === userId ? reorderTracks : undefined}
        />
      </div>
    )
  }

  if (selected) {
    return (
      <div>
        <button className="secondary" onClick={() => { setSelected(null); void loadCommunities() }}>← Voltar para Comunidades</button>
        {error && <div className="error">{error}</div>}
        {info && <div className="notice">{info}</div>}
        <div className="card">
          <h2 style={{ marginTop: 0 }}>{selected.name}</h2>
          <p><strong>Tema:</strong> {selected.theme}</p>
          {selected.description && <p className="muted">{selected.description}</p>}
          <p className="muted">
            Criada por {selected.creator_name || 'alguém'} · {selected.member_count ?? 0} {selected.member_count === 1 ? 'membro' : 'membros'} · {selected.gallery_count ?? 0} {selected.gallery_count === 1 ? 'álbum' : 'álbuns'}
          </p>
          <div className="row">
            {selected.is_member ? (
              <button className="secondary" onClick={() => void leaveCommunity(selected)}>Sair da comunidade</button>
            ) : (
              <button onClick={() => void joinCommunity(selected)}>Entrar na comunidade</button>
            )}
            {selected.creator_id === userId && (
              <button className="danger" onClick={() => void deleteCommunity(selected)}>Excluir comunidade</button>
            )}
          </div>
        </div>

        {members.length > 0 && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Membros ({members.length})</h3>
            <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
              {members.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  className="row"
                  style={{ background: 'none', border: 'none', padding: 0, cursor: onViewProfile ? 'pointer' : 'default' }}
                  onClick={() => onViewProfile?.(member.id)}
                  title={onViewProfile ? 'Ver perfil' : undefined}
                >
                  {member.avatar_url ? (
                    <img className="avatar-sm" src={resolveImageUrl('avatars', member.avatar_url) ?? ''} alt={member.display_name} />
                  ) : (
                    <span className="avatar-sm demo-avatar-fallback">{member.display_name.slice(0, 1).toUpperCase()}</span>
                  )}
                  <span>{member.display_name}{member.id === userId ? ' (você)' : ''}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {selected.is_member && !showCreateGallery && (
          <p>
            <button onClick={() => setShowCreateGallery(true)}>➕ Criar álbum nesta comunidade</button>
          </p>
        )}
        {selected.is_member && showCreateGallery ? (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Criar álbum nesta comunidade</h3>
            <p className="muted">Qualquer membro pode criar. O álbum é público, como todos os álbuns do site — qualquer pessoa logada ouve e pode curtir.</p>
            <form onSubmit={createGalleryInCommunity}>
              <label>Título do álbum</label>
              <input value={gTitle} onChange={(e) => setGTitle(e.target.value)} required placeholder="Ex.: Ao vivo no bar" />
              <label>Descrição</label>
              <input value={gDescription} onChange={(e) => setGDescription(e.target.value)} placeholder="O que tem nesso álbum?" />
              <button type="submit">Criar álbum na comunidade</button>
            </form>
            <button type="button" className="secondary" style={{ marginTop: 8 }} onClick={() => setShowCreateGallery(false)}>Cancelar</button>
          </div>
        ) : !selected.is_member ? (
          <p className="muted">Entre na comunidade para criar álbuns nela. Os álbuns abaixo são públicos: é só ouvir e curtir.</p>
        ) : null}

        <h2>Álbuns da comunidade</h2>
        {items.length === 0 ? (
          <p className="muted">Nenhumo álbum nesta comunidade ainda. {selected.is_member ? 'Crie a primeira acima.' : 'Entre na comunidade e crie a primeira.'}</p>
        ) : (
          items.map((item) => (
            <div key={item.gallery_id} className="card">
              <button
                type="button"
                className="row"
                style={{ background: 'none', border: 'none', padding: 0, cursor: onViewProfile ? 'pointer' : 'default', textAlign: 'left' }}
                onClick={() => onViewProfile?.(item.owner_id)}
                title={onViewProfile ? 'Ver perfil' : undefined}
              >
                <AlbumCoverImage coverPath={item.cover_path} title={item.title} size={64} />
                <div>
                  <strong>{item.title}</strong>{item.release_year ? <span className="muted"> ({item.release_year})</span> : ''} <span className="badge ok">🌐 Público</span>
                  <div className="muted">de {item.owner_name}{item.owner_bio ? ` — ${item.owner_bio}` : ''}</div>
                </div>
              </button>
              {item.description && <p className="muted">{item.description}</p>}
              <div className="row" style={{ flexWrap: 'wrap', marginTop: 10 }}>
                <button onClick={() => void openAlbum(item)}>🎧 Ouvir álbum</button>
                <AlbumLikeButton albumId={item.gallery_id} userId={userId} />
                <ShareAlbumButton albumId={item.gallery_id} albumTitle={item.title} userId={userId} />
                {item.owner_id !== userId && (
                  <ReportButton galleryId={item.gallery_id} galleryTitle={item.title} ownerId={item.owner_id} userId={userId} />
                )}
              </div>
            </div>
          ))
        )}
      </div>
    )
  }

  const visibleCommunities = communities
    .filter((c) => {
      if (filter === 'member' && !c.is_member) return false
      if (filter === 'mine' && c.creator_id !== userId) return false
      const term = search.trim().toLowerCase()
      if (!term) return true
      return c.name.toLowerCase().includes(term) || c.theme.toLowerCase().includes(term)
        || (c.description ?? '').toLowerCase().includes(term)
    })
    .sort((a, b) => Number(b.is_member ?? false) - Number(a.is_member ?? false))

  return (
    <div>
      <h2>Comunidades</h2>
      <p className="muted">Cada comunidade tem um tema criado por quem a criou — um estilo, uma cidade, uma cena. Entre numa comunidade para criar álbuns dentro dela; qualquer membro pode criar. Os álbuns são públicos: qualquer pessoa logada ouve e pode curtir.</p>
      {error && <div className="error">{error}</div>}
      {info && <div className="notice">{info}</div>}
      <div className="row" style={{ flexWrap: 'wrap', margin: '12px 0' }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="🔎 Buscar comunidade pelo nome ou tema..."
          style={{ flex: 1, minWidth: 220, marginBottom: 0 }}
        />
        <button type="button" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'Fechar' : '➕ Criar comunidade'}
        </button>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 16 }}>
        {([['all', 'Todas'], ['member', 'Que participo'], ['mine', 'Que criei']] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={filter === value ? '' : 'secondary'}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {showCreate && (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Criar comunidade</h3>
        <form onSubmit={createCommunity}>
          <label>Nome da comunidade</label>
          <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Ex.: MPB Autoral RJ" />
          <label>Tema</label>
          <input value={theme} onChange={(e) => setTheme(e.target.value)} required placeholder="Ex.: Voz, violão e canção autoral" />
          <label>Descrição (opcional)</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Do que é essa comunidade?" />
          <button type="submit">Criar comunidade</button>
        </form>
      </div>
      )}
      {visibleCommunities.length === 0 ? (
        <p className="muted">
          {communities.length === 0
            ? 'Nenhuma comunidade ainda. Crie a primeira no botão acima.'
            : 'Nenhuma comunidade encontrada com essa busca/filtro.'}
        </p>
      ) : (
        visibleCommunities.map((c) => (
          <div key={c.id} className="card">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <button
                  type="button"
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', fontSize: 'inherit' }}
                  onClick={() => setSelected(c)}
                  title="Abrir comunidade"
                >
                  <strong>{c.name}</strong>
                </button>
                {c.is_member && <> <span className="badge ok">Você participa</span></>}
                {c.creator_id === userId && <> <span className="badge">Criada por você</span></>}
                <p className="muted" style={{ margin: '4px 0' }}>Tema: {c.theme}</p>
                {c.description && <p className="muted" style={{ margin: '4px 0' }}>{c.description}</p>}
                <p className="muted" style={{ margin: '4px 0' }}>
                  Criada por {c.creator_name || 'alguém'} · {c.member_count ?? 0} {c.member_count === 1 ? 'membro' : 'membros'} · {c.gallery_count ?? 0} {c.gallery_count === 1 ? 'álbum' : 'álbuns'}
                </p>
              </div>
              <div className="row">
                <button onClick={() => setSelected(c)}>Abrir</button>
                {c.is_member ? (
                  <button className="secondary" onClick={() => void leaveCommunity(c)}>Sair</button>
                ) : (
                  <button className="secondary" onClick={() => void joinCommunity(c)}>Entrar</button>
                )}
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  )
}
