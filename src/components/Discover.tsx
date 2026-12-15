import { useEffect, useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { sortTracks, type DiscoverGallery, type Gallery, type Photo } from '../lib/types'
import AlbumPlayer from './AlbumPlayer'
import AlbumLikeButton from './AlbumLikeButton'
import ShareAlbumButton from './ShareAlbumButton'
import { AlbumCoverImage } from './AlbumCover'
import ReportButton from './ReportButton'

export default function Discover({ userId, onViewProfile }: { userId: string; onViewProfile?: (ownerId: string) => void }) {
  const [items, setItems] = useState<DiscoverGallery[]>([])
  const [error, setError] = useState('')
  const [openGallery, setOpenGallery] = useState<Gallery | null>(null)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [query, setQuery] = useState('')

  async function load() {
    if (!supabase) return
    const { data, error } = await supabase.rpc('discover_galleries')
    if (error) setError(error.message)
    setItems((data as DiscoverGallery[]) ?? [])
  }
  useEffect(() => { void load() }, [])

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
        <button className="secondary" onClick={() => setOpenGallery(null)}>← Voltar para Descobrir</button>
        <h2>{openGallery.title}{openGallery.release_year ? ` (${openGallery.release_year})` : ''}</h2>
        <p className="muted">{openGallery.description}</p>
        <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
          <AlbumLikeButton albumId={openGallery.id} userId={userId} />
          <ShareAlbumButton albumId={openGallery.id} albumTitle={openGallery.title} userId={userId} projectId={openGallery.project_id} />
          <ReportButton galleryId={openGallery.id} galleryTitle={openGallery.title} ownerId={openGallery.owner_id} userId={userId} />
        </div>
        <AlbumPlayer tracks={photos} userId={userId} albumId={openGallery.id} albumTitle={openGallery.title} ownerId={openGallery.owner_id} coverPath={openGallery.cover_path} />
      </div>
    )
  }

  return (
    <div>
      <h2>🎧 Descobrir álbuns</h2>
      <p className="muted">Álbuns públicos de outros músicos: aperte o play, ouça o álbum inteiro e curta os que você gostar.</p>
      <input value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar pelo nome do álbum ou da banda/artista..." />
      {error && <div className="error">{error}</div>}
      {items.length === 0 ? (
        <p className="muted">Nenhum álbum de outras pessoas por aqui ainda. Convide alguém para criar uma conta.</p>
      ) : (
        items.filter((item) => !query.trim() || `${item.title} ${item.owner_name}`.toLowerCase().includes(query.trim().toLowerCase())).map((item) => (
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
                {item.community_name && <span className="badge" style={{ marginLeft: 6 }}>{item.community_name}</span>}
                <div className="muted">de {item.owner_name}{item.owner_bio ? ` — ${item.owner_bio}` : ''}</div>
              </div>
            </button>
            {item.description && <p className="muted">{item.description}</p>}
            <div className="row" style={{ flexWrap: 'wrap', marginTop: 10 }}>
              <button onClick={() => void openAlbum(item)}>🎧 Ouvir álbum</button>
              <AlbumLikeButton albumId={item.gallery_id} userId={userId} />
              <ShareAlbumButton albumId={item.gallery_id} albumTitle={item.title} userId={userId} />
              <ReportButton galleryId={item.gallery_id} galleryTitle={item.title} ownerId={item.owner_id} userId={userId} />
            </div>
          </div>
        ))
      )}
    </div>
  )
}
