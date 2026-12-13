import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatSupabaseError } from '../lib/errors'

/** Compartilha um álbum no feed, com texto opcional. */
export default function ShareAlbumButton({
  albumId, albumTitle, userId, projectId,
}: {
  albumId: string
  albumTitle: string
  userId: string
  projectId?: string | null
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [sharing, setSharing] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  async function share() {
    if (!supabase || sharing) return
    setSharing(true)
    setError('')
    let actingId: string | null = null
    try {
      const raw = localStorage.getItem('ea-acting-project')
      if (raw) actingId = (JSON.parse(raw) as { id: string }).id
    } catch { actingId = null }
    const { error: err } = await supabase.from('feed_posts').insert({
      author_id: userId,
      project_id: actingId ?? projectId ?? null,
      kind: 'gallery',
      body: text.trim() || albumTitle,
      gallery_id: albumId,
    })
    setSharing(false)
    if (err) setError(formatSupabaseError(err, 'Erro ao compartilhar no feed.'))
    else { setDone(true); setOpen(false); setText('') }
  }

  if (done) return <span className="badge ok">✅ Álbum compartilhado no feed</span>

  return (
    <span>
      <button type="button" className="secondary" onClick={() => setOpen(!open)}>
        📣 Compartilhar no feed
      </button>
      {open && (
        <span className="card" style={{ display: 'block', marginTop: 10 }}>
          <label>Texto do compartilhamento (opcional)</label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2}
            placeholder={`Ex.: Ouça “${albumTitle}”, nosso álbum novo! 🎧`} />
          {error && <span className="error" style={{ display: 'block' }}>{error}</span>}
          <button type="button" onClick={() => void share()} disabled={sharing}>
            {sharing ? 'Compartilhando...' : 'Compartilhar álbum no feed'}
          </button>
        </span>
      )}
    </span>
  )
}
