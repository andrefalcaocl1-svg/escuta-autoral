import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const ALBUM_LIKE_CHANGED_EVENT = 'escuta-autoral:album-like-changed'

/**
 * Curtida do álbum inteiro (além da curtida de cada música): uma por
 * pessoa por álbum, com contagem e nomes de quem curtiu. Tocar de novo
 * descurte. Todas as cópias do botão do mesmo álbum (card e página do
 * álbum) se sincronizam pelo evento acima.
 */
export default function AlbumLikeButton({
  albumId,
  userId,
}: {
  albumId: string
  userId: string
}) {
  const [count, setCount] = useState(0)
  const [mine, setMine] = useState(false)
  const [likerNames, setLikerNames] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const mineRef = useRef(false)

  const load = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase
      .from('album_likes')
      .select('user_id, created_at')
      .eq('gallery_id', albumId)
      .order('created_at', { ascending: true })
    const rows = (data as { user_id: string }[]) ?? []
    setCount(rows.length)
    const isMine = rows.some((r) => r.user_id === userId)
    setMine(isMine)
    mineRef.current = isMine
    const ids = [...new Set(rows.map((r) => r.user_id))]
    if (ids.length) {
      const { data: profiles } = await supabase
        .from('profiles').select('id, display_name').in('id', ids)
      const nameById = new Map(
        ((profiles as { id: string; display_name: string }[]) ?? []).map((p) => [p.id, p.display_name]),
      )
      setLikerNames(ids.map((id) => (id === userId ? 'você' : nameById.get(id) ?? 'Alguém')))
    } else {
      setLikerNames([])
    }
  }, [albumId, userId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    function handler(e: Event) {
      if ((e as CustomEvent).detail?.albumId === albumId) void load()
    }
    window.addEventListener(ALBUM_LIKE_CHANGED_EVENT, handler)
    return () => window.removeEventListener(ALBUM_LIKE_CHANGED_EVENT, handler)
  }, [albumId, load])

  async function toggle() {
    if (!supabase || busy) return
    setBusy(true)
    const wasMine = mineRef.current
    // Atualização otimista: mostra na hora e corrige ao recarregar.
    mineRef.current = !wasMine
    setMine(!wasMine)
    setCount((c) => Math.max(0, c + (wasMine ? -1 : 1)))
    try {
      if (wasMine) {
        const { error } = await supabase
          .from('album_likes').delete()
          .eq('gallery_id', albumId).eq('user_id', userId)
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('album_likes').insert({ gallery_id: albumId, user_id: userId })
        if (error) throw error
      }
      await load()
      window.dispatchEvent(
        new CustomEvent(ALBUM_LIKE_CHANGED_EVENT, { detail: { albumId } }),
      )
    } catch {
      await load()
    } finally {
      setBusy(false)
    }
  }

  const shownNames = likerNames.slice(0, 3)
  const extraNames = likerNames.length - shownNames.length
  return (
    <span className="row" style={{ flexWrap: 'wrap', gap: 8 }} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={mine ? '' : 'secondary'}
        disabled={busy}
        aria-pressed={mine}
        aria-label={mine ? 'Você curtiu este álbum — toque para descurtir' : 'Curtir este álbum'}
        title={mine ? 'Você curtiu este álbum — toque para descurtir' : 'Curtir este álbum'}
        onClick={(e) => { e.stopPropagation(); void toggle() }}
      >
        {mine ? '❤️' : '🤍'} Curtir álbum{count > 0 ? ` · ${count}` : ''}
      </button>
      {likerNames.length > 0 && (
        <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>
          Curtido por {shownNames.join(', ')}{extraNames > 0 ? ` e mais ${extraNames}` : ''}
        </span>
      )}
    </span>
  )
}
