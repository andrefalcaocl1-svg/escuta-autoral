import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  notifyReactionChanged,
  onReactionChanged,
  summarizeReactions,
  toggleReaction,
} from '../lib/reactions'

interface Props {
  photoId: string
  userId: string
}

/**
 * Reações com emojis numa foto ou vídeo: UMA reação por usuário por
 * foto. Tocar no mesmo emoji remove a reação; tocar noutro emoji
 * SUBSTITUI a anterior — nunca soma uma segunda (a troca é atômica no
 * banco, ver toggle_photo_reaction em supabase/schema.sql, e a tabela
 * tem unique(photo_id, user_id)).
 *
 * A mesma foto tem DUAS barras montadas ao mesmo tempo (grade e
 * visualização ampliada). Cada troca avisa a outra pelo evento
 * REACTION_CHANGED_EVENT, para as duas mostrarem sempre a mesma
 * reação — antes, a grade ficava com a reação antiga depois de trocar
 * na ampliada, parecendo que a pessoa tinha reagido duas vezes.
 *
 * Só aparece para quem pode ver a foto (dono da galeria ou aprovado)
 * — o RLS da tabela photo_reactions garante isso no banco.
 */
export default function PhotoReactions({ photoId, userId }: Props) {
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [myEmoji, setMyEmoji] = useState<string | null>(null)
  const [likerNames, setLikerNames] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  // Ref espelha o estado: o toggle precisa ler a reação atual sem
  // depender do closure do render (dois toques rápidos, ou um toque
  // na grade e outro na ampliada, não podem se basear em estado velho).
  const myEmojiRef = useRef<string | null>(null)

  const load = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase
      .from('photo_reactions')
      .select('photo_id,user_id,emoji,created_at')
      .eq('photo_id', photoId)
    const rows = (data as { photo_id: string; user_id: string; emoji: string; created_at: string }[]) ?? []
    const summary = summarizeReactions(rows, userId)
    setCounts(summary.counts)
    setMyEmoji(summary.myEmoji)
    myEmojiRef.current = summary.myEmoji
    // Quem curtiu: nomes de quem reagiu (uma vez por pessoa).
    const likerIds = [...new Set(rows.map((r) => r.user_id))]
    if (likerIds.length) {
      const { data: profiles } = await supabase
        .from('profiles').select('id, display_name').in('id', likerIds)
      const nameById = new Map(((profiles as { id: string; display_name: string }[]) ?? []).map((pr) => [pr.id, pr.display_name]))
      setLikerNames(likerIds.map((id) => (id === userId ? 'você' : nameById.get(id) ?? 'Alguém')))
    } else {
      setLikerNames([])
    }
  }, [photoId, userId])

  useEffect(() => { void load() }, [load])

  // Mantém esta instância sincronizada com a outra (grade/ampliada).
  useEffect(() => onReactionChanged(photoId, () => { void load() }), [photoId, load])

  async function toggle(emoji: string) {
    if (!supabase || busy) return
    setBusy(true)
    const prev = myEmojiRef.current
    const next = prev === emoji ? null : emoji
    // Atualização otimista: mostra a troca na hora e corrige ao recarregar.
    myEmojiRef.current = next
    setMyEmoji(next)
    setCounts((c) => {
      const copy = { ...c }
      if (prev) {
        copy[prev] = (copy[prev] ?? 1) - 1
        if (copy[prev] <= 0) delete copy[prev]
      }
      if (next) copy[next] = (copy[next] ?? 0) + 1
      return copy
    })
    try {
      const result = await toggleReaction(supabase, photoId, userId, emoji, prev)
      myEmojiRef.current = result
      setMyEmoji(result)
      await load()
      notifyReactionChanged(photoId)
    } catch {
      // Se falhar (ex.: sem acesso à foto), recarrega para voltar ao estado real.
      await load()
    } finally {
      setBusy(false)
    }
  }

  const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
  const mine = myEmoji !== null
  const shownNames = likerNames.slice(0, 3)
  const extraNames = likerNames.length - shownNames.length
  return (
    <div className="reactions" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={mine ? 'reaction-btn active' : 'reaction-btn'}
        disabled={busy}
        aria-label={mine ? 'Você curtiu — toque para descurtir' : 'Curtir'}
        title={mine ? 'Você curtiu — toque para descurtir' : 'Curtir'}
        onClick={(e) => { e.stopPropagation(); void toggle('❤️') }}
      >
        {mine ? '❤️' : '🤍'}{total > 0 ? ` ${total}` : ''}
      </button>
      {likerNames.length > 0 && (
        <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>
          Curtido por {shownNames.join(', ')}{extraNames > 0 ? ` e mais ${extraNames}` : ''}
        </span>
      )}
    </div>
  )
}
