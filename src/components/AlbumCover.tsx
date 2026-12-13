import { useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'
import type { Gallery } from '../lib/types'

/** Capa do álbum: imagem enviada pelo dono, ou o fone padrão. */
export function AlbumCoverImage({
  coverPath,
  title,
  size = 64,
}: {
  coverPath?: string | null
  title?: string
  size?: number
}) {
  const url = resolveImageUrl('album-tracks', coverPath)
  const [open, setOpen] = useState(false)
  if (url) {
    return (
      <>
        <img
          src={url}
          alt={title ? `Capa do álbum ${title}` : 'Capa do álbum'}
          title="Clique para ver a capa grande"
          className="album-cover-img"
          style={{ width: size, height: size, cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); setOpen(true) }}
        />
        {open && (
          <div className="lightbox" onClick={(e) => { e.stopPropagation(); setOpen(false) }}>
            <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
              <img src={url} alt={title ? `Capa do álbum ${title}` : 'Capa do álbum'} />
              {title && <p className="muted">{title}</p>}
              <button type="button" onClick={() => setOpen(false)}>Fechar ✕</button>
            </div>
          </div>
        )}
      </>
    )
  }
  return (
    <div className="album-cover" style={{ width: size, height: size }} aria-hidden="true">
      🎧
    </div>
  )
}

/** Enviar/trocar/remover a capa do próprio álbum. */
export default function AlbumCoverUpload({
  gallery,
  onChanged,
}: {
  gallery: Gallery
  onChanged: (coverPath: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  async function upload(file: File) {
    setError('')
    setInfo('')
    if (!file.type.startsWith('image/')) {
      setError('Escolha uma imagem (JPG, PNG ou WebP) para a capa.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('A imagem da capa é muito grande: o limite é 10 MB.')
      return
    }
    setBusy(true)
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const safeName = file.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '') || 'capa.jpg'
      const path = `${gallery.owner_id}/${gallery.id}/capa-${crypto.randomUUID()}-${safeName}`
      const { error: upErr } = await supabase.storage.from('album-tracks').upload(path, file)
      if (upErr) throw upErr
      const { error } = await supabase
        .from('galleries')
        .update({ cover_path: path })
        .eq('id', gallery.id)
      if (error) throw error
      if (gallery.cover_path) {
        await supabase.storage.from('album-tracks').remove([gallery.cover_path])
      }
      setInfo('Capa do álbum atualizada!')
      onChanged(path)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar a capa.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!confirm('Remover a capa deste álbum?')) return
    setBusy(true)
    setError('')
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const { error } = await supabase
        .from('galleries')
        .update({ cover_path: null })
        .eq('id', gallery.id)
      if (error) throw error
      if (gallery.cover_path) {
        await supabase.storage.from('album-tracks').remove([gallery.cover_path])
      }
      setInfo('Capa removida.')
      onChanged(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover a capa.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <label>Capa do álbum</label>
      <div className="row" style={{ alignItems: 'center', gap: 14 }}>
        <AlbumCoverImage coverPath={gallery.cover_path} title={gallery.title} size={96} />
        <div style={{ flex: 1 }}>
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void upload(f)
              e.target.value = ''
            }}
          />
          <p className="muted">
            {busy
              ? 'Enviando a capa...'
              : 'Imagem quadrada fica melhor (JPG, PNG ou WebP, até 10 MB). Ela aparece no player, no Descobrir, no seu perfil e nas comunidades.'}
          </p>
          {gallery.cover_path && (
            <button type="button" className="secondary" disabled={busy} onClick={() => void remove()}>
              Remover capa
            </button>
          )}
        </div>
      </div>
      {info && <div className="notice">{info}</div>}
      {error && <div className="error">{error}</div>}
    </div>
  )
}
