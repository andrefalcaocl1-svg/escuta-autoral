import { useState } from 'react'
import { sha256, supabase } from '../lib/supabase'
import type { Photo, SharedPhotoRow } from '../lib/types'
import AlbumPlayer from './AlbumPlayer'

export default function SharedView({ token }: { token: string }) {
  const [password, setPassword] = useState('')
  const [rows, setRows] = useState<SharedPhotoRow[] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function open(e?: React.FormEvent) {
    e?.preventDefault()
    setError('')
    setLoading(true)
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const { data, error } = await supabase.rpc('get_shared_gallery', {
        p_token: token,
        p_password_hash: password ? await sha256(password) : null,
      })
      if (error) throw error
      const list = (data as SharedPhotoRow[]) ?? []
      if (list.length === 0) throw new Error('Link inválido, expirado ou senha incorreta.')
      setRows(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível abrir este link.')
    } finally {
      setLoading(false)
    }
  }

  const tracks: Photo[] = (rows ?? [])
    .filter((r) => r.storage_path)
    .map((r, i) => ({
      id: `${r.storage_path}-${i}`,
      gallery_id: r.gallery_id,
      owner_id: '',
      storage_path: r.storage_path as string,
      caption: r.caption ?? '',
      media_type: 'audio',
      duration_seconds: r.duration_seconds,
      created_at: r.photo_created_at ?? '',
    }))

  return (
    <div className="container" style={{ maxWidth: 720 }}>
      <h1>🎧 Escuta <span style={{ color: 'var(--accent)' }}>Autoral</span></h1>
      {!rows ? (
        <div className="card">
          <h2>Álbum compartilhado por link</h2>
          <p className="muted">Se o link tiver senha, digite-a abaixo. Depois é só apertar o play e ouvir o álbum inteiro.</p>
          {error && <div className="error">{error}</div>}
          <form onSubmit={open}>
            <label>Senha do link (se houver)</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Deixe vazio se o link não tem senha" />
            <button type="submit" disabled={loading}>{loading ? 'Abrindo...' : 'Abrir álbum'}</button>
          </form>
        </div>
      ) : (
        <div>
          <h2>{rows[0].title}</h2>
          <p className="muted">{rows[0].description} · de {rows[0].owner_name}</p>
          <AlbumPlayer tracks={tracks} albumTitle={rows[0].title} coverPath={rows[0].cover_path} />
          <p className="muted">
            Gostou? <a href="/">Crie sua conta grátis na Escuta Autoral</a> para montar seu álbum,
            seguir outros músicos e participar das comunidades.
          </p>
        </div>
      )}
    </div>
  )
}
