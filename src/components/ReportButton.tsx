import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { REPORT_REASONS, type ReportReason } from '../lib/types'

/**
 * Botão "Denunciar" para um álbum (ou uma música específica dele).
 * Qualquer usuário logado pode denunciar o álbum de OUTRA pessoa — nunca
 * a própria (nesse caso o botão nem aparece). Uma denúncia por usuário por
 * álbum: se você já denunciou, aparece "Denúncia enviada — em análise."
 * e não dá para denunciar de novo.
 *
 * A denúncia vai para a fila de moderação (tabela reports): só o admin vê
 * a fila, e o admin só consegue abrir o álbum denunciado para revisar —
 * cada acesso fica registrado no log de moderação (ver README e
 * supabase/schema.sql). Denunciar NÃO dá acesso ao álbum.
 */
export default function ReportButton({
  galleryId,
  galleryTitle,
  ownerId,
  userId,
  photoId,
  photoCaption,
}: {
  galleryId: string
  galleryTitle: string
  ownerId: string
  userId: string
  /** Denunciar uma música específica (opcional — sem ele, é o álbum). */
  photoId?: string
  photoCaption?: string
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<ReportReason>('conteúdo impróprio')
  const [comment, setComment] = useState('')
  const [alreadyReported, setAlreadyReported] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) return
    supabase
      .from('reports')
      .select('id')
      .eq('gallery_id', galleryId)
      .eq('reporter_id', userId)
      .limit(1)
      .then(({ data }) => {
        if (data && data.length > 0) setAlreadyReported(true)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [galleryId, userId])

  // Não faz sentido denunciar o próprio álbum (depois dos hooks, para
  // não quebrar a ordem deles quando as props mudarem).
  if (ownerId === userId) return null

  async function submit() {
    setError('')
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const { error } = await supabase.from('reports').insert({
        gallery_id: galleryId,
        reporter_id: userId,
        owner_id: ownerId,
        photo_id: photoId ?? null,
        gallery_title: galleryTitle,
        reason,
        comment: comment.trim(),
        status: 'open',
      })
      if (error) {
        // Unique (gallery_id, reporter_id): já denunciou este álbum.
        if (error.code === '23505') {
          setAlreadyReported(true)
          setOpen(false)
          return
        }
        throw error
      }
      setSent(true)
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar a denúncia.')
    }
  }

  if (alreadyReported || sent) {
    return <p className="muted">🚩 Denúncia enviada — em análise pela moderação.</p>
  }

  if (!open) {
    return (
      <button className="secondary" onClick={() => setOpen(true)}>
        Denunciar{photoId ? ' esta música' : ' álbum'}
      </button>
    )
  }

  return (
    <div className="card" style={{ marginTop: 10 }}>
      <h3 style={{ marginTop: 0 }}>
        Denunciar {photoId ? `esta ${photoCaption ? `música — “${photoCaption}”` : 'música'}` : `o álbum “${galleryTitle}”`}
      </h3>
      <p className="muted">
        A denúncia vai para a moderação. O administrador só vai abrir este álbum para revisar
        a denúncia — e esse acesso fica registrado. Você não precisa ter acesso ao álbum para denunciar.
      </p>
      {error && <div className="error">{error}</div>}
      <label>Motivo</label>
      <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
        {REPORT_REASONS.map((r) => (
          <option key={r} value={r}>{r}</option>
        ))}
      </select>
      <label>Comentário (opcional)</label>
      <input
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="O que há de errado? (opcional)"
      />
      <div className="row">
        <button onClick={() => void submit()}>Enviar denúncia</button>
        <button className="secondary" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </div>
  )
}
