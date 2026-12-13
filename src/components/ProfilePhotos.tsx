import { useCallback, useEffect, useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'

interface ProfilePhoto {
  id: string
  user_id: string
  storage_path: string
  caption: string
  created_at: string
}

/**
 * Galeria de fotos do perfil do artista: fotos de show, bastidores,
 * ensaio... Com canEdit, o dono envia várias de uma vez e pode excluir.
 * Quem visita vê a grade e clica para ampliar.
 */
export default function ProfilePhotos({
  profileId,
  canEdit = false,
  ownerName,
}: {
  profileId: string
  canEdit?: boolean
  ownerName?: string
}) {
  const [photos, setPhotos] = useState<ProfilePhoto[]>([])
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [uploading, setUploading] = useState(false)
  const [open, setOpen] = useState<ProfilePhoto | null>(null)

  const load = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('profile_photos')
      .select('id, user_id, storage_path, caption, created_at')
      .eq('user_id', profileId)
      .order('created_at', { ascending: false })
    if (error) {
      setPhotos([])
      return
    }
    setPhotos((data as ProfilePhoto[]) ?? [])
  }, [profileId])

  useEffect(() => { void load() }, [load])

  async function upload(files: File[]) {
    setError('')
    setInfo('')
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) {
      setError('Escolha imagens (JPG, PNG ou WebP) para a galeria.')
      return
    }
    const tooBig = images.filter((f) => f.size > 10 * 1024 * 1024)
    const valid = images.filter((f) => f.size <= 10 * 1024 * 1024)
    setUploading(true)
    let done = 0
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      for (const file of valid) {
        setInfo(`Enviando foto ${done + 1} de ${valid.length}...`)
        const safeName = file.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9._-]+/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '') || 'foto.jpg'
        const path = `${profileId}/fotos/${crypto.randomUUID()}-${safeName}`
        const { error: upErr } = await supabase.storage.from('album-tracks').upload(path, file)
        if (upErr) throw upErr
        const { error } = await supabase.from('profile_photos').insert({
          user_id: profileId,
          storage_path: path,
          caption: '',
        })
        if (error) throw error
        done += 1
        await load()
      }
      setInfo(done === 1 ? 'Foto adicionada à galeria!' : `${done} fotos adicionadas à galeria!`)
      if (tooBig.length > 0) {
        setError(`Não subiu (acima de 10 MB): ${tooBig.map((f) => f.name).join(', ')}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar as fotos.')
    } finally {
      setUploading(false)
    }
  }

  async function remove(photo: ProfilePhoto) {
    if (!confirm('Excluir esta foto da galeria?')) return
    if (!supabase) return
    await supabase.storage.from('album-tracks').remove([photo.storage_path])
    await supabase.from('profile_photos').delete().eq('id', photo.id)
    setOpen(null)
    await load()
  }

  if (!canEdit && photos.length === 0) return null

  return (
    <div className="card">
      <h2>📸 Galeria de fotos{ownerName ? ` de ${ownerName}` : ''}</h2>
      {canEdit && (
        <>
          <p className="muted">Fotos de show, bastidores e ensaio. Dá para escolher várias de uma vez.</p>
          {error && <div className="error">{error}</div>}
          {info && <div className="notice">{info}</div>}
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={uploading}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              if (files.length > 0) void upload(files)
              e.target.value = ''
            }}
          />
        </>
      )}
      {photos.length === 0 && canEdit && <p className="muted">Você ainda não adicionou fotos.</p>}
      <div className="profile-photos-grid">
        {photos.map((photo) => (
          <button
            key={photo.id}
            type="button"
            className="profile-photo-thumb"
            onClick={() => setOpen(photo)}
            aria-label="Ampliar foto"
          >
            <img src={resolveImageUrl('album-tracks', photo.storage_path) ?? ''} alt={photo.caption || 'Foto do perfil'} loading="lazy" />
          </button>
        ))}
      </div>
      {open && (
        <div className="lightbox" onClick={() => setOpen(null)}>
          <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <img src={resolveImageUrl('album-tracks', open.storage_path) ?? ''} alt={open.caption || 'Foto do perfil'} />
            <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}>
              <button onClick={() => setOpen(null)}>Fechar ✕</button>
              {canEdit && (
                <button className="danger" onClick={() => void remove(open)}>Excluir foto</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
