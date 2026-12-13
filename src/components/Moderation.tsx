import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  MODERATION_ACTION_LABEL,
  PROFILE_PUBLIC_COLUMNS,
  REPORT_STATUS_LABEL,
  type ModerationLogEntry,
  type Photo,
  type Profile,
  type Report,
} from '../lib/types'
import AlbumPlayer from './AlbumPlayer'

/**
 * Aba Moderação — visível SÓ para o administrador (is_admin).
 *
 * O que o admin pode fazer aqui — e nada mais:
 *   1) ver a fila de denúncias (abertas e resolvidas);
 *   2) REVISAR um álbum denunciado, para decidir o que fazer — a
 *      revisão só funciona se a denúncia estiver aberta, e o acesso é
 *      REGISTRADO no log de moderação antes de qualquer música aparecer;
 *   3) decidir: MANTER o álbum (arquiva a denúncia), REMOVER o álbum
 *      ou REMOVER UMA música dela.
 *
 * Os álbuns são públicos para todos os usuários logados, inclusive o
 * admin — mas a moderação em si só age sobre álbuns denunciados, e
 * cada revisão e decisão fica registrada no log abaixo.
 */

interface ReviewRow {
  gallery_id: string
  title: string
  description: string
  owner_id: string
  owner_name: string
  photo_id: string | null
  storage_path: string | null
  caption: string | null
  media_type: 'audio' | 'photo' | 'video' | null
  duration_seconds: number | null
  photo_created_at: string | null
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function Moderation() {
  const [reports, setReports] = useState<Report[]>([])
  const [log, setLog] = useState<ModerationLogEntry[]>([])
  const [people, setPeople] = useState<Record<string, Profile>>({})
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [reviewing, setReviewing] = useState<Report | null>(null)
  const [reviewPhotos, setReviewPhotos] = useState<Photo[]>([])
  const [reviewTitle, setReviewTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [contractors, setContractors] = useState<Profile[]>([])

  async function load() {
    if (!supabase) return
    const { data: reps, error: e1 } = await supabase
      .from('reports')
      .select('*')
      .order('created_at', { ascending: false })
    if (e1) setError(e1.message)
    const list = (reps as Report[]) ?? []
    setReports(list)
    const { data: entries, error: e2 } = await supabase
      .from('moderation_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (e2) setError(e2.message)
    setLog((entries as ModerationLogEntry[]) ?? [])
    // Nomes de quem denunciou, dos donos e dos admins do registro — só
    // nome e foto (o e-mail nunca aparece, como no resto do site).
    const ids = [...new Set([
      ...list.map((r) => r.reporter_id),
      ...list.map((r) => r.owner_id),
      ...((entries as ModerationLogEntry[]) ?? []).map((l) => l.admin_id),
    ])]
    if (ids.length > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select(PROFILE_PUBLIC_COLUMNS)
        .in('id', ids)
      const map: Record<string, Profile> = {}
      for (const p of (profs as Profile[]) ?? []) map[p.id] = p
      setPeople(map)
    }
  }
  useEffect(() => { void load() }, [])

  async function review(report: Report) {
    if (!supabase) return
    setError('')
    setInfo('')
    setBusy(true)
    try {
      // A função registra o acesso no log ANTES de devolver as fotos
      // (ver supabase/schema.sql) — e só funciona com denúncia aberta.
      const { data, error } = await supabase.rpc('review_gallery', { p_report_id: report.id })
      if (error) throw error
      const rows = (data as ReviewRow[]) ?? []
      setReviewTitle(rows[0]?.title ?? report.gallery_title)
      setReviewPhotos(
        rows
          .filter((r) => r.photo_id)
          .map((r) => ({
            id: r.photo_id as string,
            gallery_id: report.gallery_id ?? '',
            owner_id: rows[0]?.owner_id ?? report.owner_id,
            storage_path: r.storage_path ?? '',
            caption: r.caption ?? '',
            media_type: r.media_type ?? 'audio',
            duration_seconds: r.duration_seconds,
            created_at: r.photo_created_at ?? '',
          })),
      )
      setReviewing(report)
      setInfo('Acesso registrado no log de moderação (abaixo). Revisar não aprova acesso — depois daqui, você continua sem ver este álbum.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao revisar a denúncia.')
    } finally {
      setBusy(false)
    }
  }

  async function dismiss(report: Report) {
    if (!supabase) return
    setError('')
    setBusy(true)
    try {
      const { error } = await supabase.rpc('moderate_dismiss_report', { p_report_id: report.id })
      if (error) throw error
      setInfo(`Denúncia sobre “${report.gallery_title}” arquivada — álbum mantida.`)
      setReviewing(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao arquivar a denúncia.')
    } finally {
      setBusy(false)
    }
  }

  async function removeGallery(report: Report) {
    if (!confirm(`Remover o álbum “${report.gallery_title}” e todas as músicas dela? Essa ação não pode ser desfeita.`)) return
    if (!supabase) return
    setError('')
    setBusy(true)
    try {
      const { error } = await supabase.rpc('moderate_remove_gallery', { p_report_id: report.id })
      if (error) throw error
      setInfo(`Álbum “${report.gallery_title}” removida.`)
      setReviewing(null)
      setReviewPhotos([])
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover o álbum.')
    } finally {
      setBusy(false)
    }
  }

  async function removePhoto(report: Report, photo: Photo) {
    if (!confirm(`Remover a música "${photo.caption || 'esta faixa'}" do álbum?`)) return
    if (!supabase) return
    setError('')
    setBusy(true)
    try {
      const { error } = await supabase.rpc('moderate_remove_photo', { p_report_id: report.id, p_photo_id: photo.id })
      if (error) throw error
      setInfo('Música removida. A denúncia foi resolvida.')
      setReviewing(null)
      setReviewPhotos([])
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover a música.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!supabase) return
    void supabase.from('profiles').select(PROFILE_PUBLIC_COLUMNS)
      .eq('account_type', 'contractor').order('display_name')
      .then(({ data }) => setContractors((data as Profile[]) ?? []))
  }, [info])

  const openReports = reports.filter((r) => r.status === 'open')
  const resolvedReports = reports.filter((r) => r.status !== 'open')

  if (reviewing) {
    return (
      <div>
        <button className="secondary" onClick={() => { setReviewing(null); setReviewPhotos([]) }}>← Voltar para a fila</button>
        <h2>Revisando: {reviewTitle}</h2>
        <p className="muted">
          Denúncia de {people[reviewing.reporter_id]?.display_name ?? 'alguém'} · Motivo: {reviewing.reason}
          {reviewing.comment ? ` · “${reviewing.comment}”` : ''} · Dono: {people[reviewing.owner_id]?.display_name ?? 'alguém'}
        </p>
        <p className="muted">Este acesso foi registrado no log de moderação. Você está ouvindo as músicas só para decidir sobre esta denúncia.</p>
        {error && <div className="error">{error}</div>}
        {info && <div className="notice">{info}</div>}
        <AlbumPlayer
          tracks={reviewPhotos}
          albumTitle={reviewTitle}
          onRemoveTrack={(p) => removePhoto(reviewing, p)}
          removeLabel="Remover música"
        />
        <div className="row" style={{ marginTop: 16 }}>
          <button disabled={busy} onClick={() => void dismiss(reviewing)}>Manter álbum</button>
          <button className="danger" disabled={busy} onClick={() => void removeGallery(reviewing)}>Remover álbum inteiro</button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <h2>Moderação</h2>
      <p className="muted">
        Você é administrador. Os álbuns são públicos para todo mundo logado, mas aqui você só age sobre
        álbuns denunciados — e cada revisão fica registrada no log abaixo, para a moderação ser transparente.
      </p>
      {error && <div className="error">{error}</div>}
      {info && <div className="notice">{info}</div>}

      <h2>Contratantes e selo de verificado ✓</h2>
      <p className="muted">Confirme que a casa/produtor/empresárioa é real para dar segurança aos músicos. O selo aparece no perfil do contratante.</p>
      {contractors.length === 0 ? (
        <p className="muted">Nenhum contratante cadastrado ainda.</p>
      ) : contractors.map((c) => (
        <div key={c.id} className="card row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <strong>{c.display_name}</strong>{c.is_verified ? ' ✓ Verificado' : ''}
            <div className="muted">{[c.venue_type, c.neighborhood, c.city].filter(Boolean).join(' · ')}</div>
          </div>
          <button type="button" className={c.is_verified ? 'danger' : ''} onClick={() => void (async () => {
            if (!supabase) return
            const { error } = await supabase.from('profiles')
              .update({ is_verified: !c.is_verified }).eq('id', c.id)
            if (error) setError(error.message)
            else setInfo(c.is_verified ? `Selo retirado de ${c.display_name}.` : `${c.display_name} agora é contratante verificado ✓`)
          })()}>
            {c.is_verified ? 'Retirar selo' : '✓ Verificar'}
          </button>
        </div>
      ))}

      <h2>Denúncias abertas</h2>
      {openReports.length === 0 ? (
        <p className="muted">Nenhuma denúncia aberta. Quando alguém denunciar um álbum, ela aparece aqui.</p>
      ) : (
        openReports.map((r) => (
          <div key={r.id} className="card">
            <strong>“{r.gallery_title}”</strong>{' '}
            <span className="badge warn">Aberta</span>
            <p className="muted" style={{ margin: '6px 0' }}>
              Dono: {people[r.owner_id]?.display_name ?? 'alguém'} · Denunciado por {people[r.reporter_id]?.display_name ?? 'alguém'} · {fmtDate(r.created_at)}
            </p>
            <p>
              <strong>Motivo:</strong> {r.reason}
              {r.comment ? <> · <strong>Comentário:</strong> “{r.comment}”</> : ''}
            </p>
            <div className="row">
              <button disabled={busy} onClick={() => void review(r)}>Revisar álbum</button>
              <button className="secondary" disabled={busy} onClick={() => void dismiss(r)}>Manter álbum</button>
              <button className="danger" disabled={busy} onClick={() => void removeGallery(r)}>Remover álbum</button>
            </div>
          </div>
        ))
      )}

      <h2>Denúncias resolvidas</h2>
      {resolvedReports.length === 0 ? (
        <p className="muted">Nenhuma denúncia resolvida ainda.</p>
      ) : (
        resolvedReports.map((r) => (
          <div key={r.id} className="card">
            <strong>“{r.gallery_title}”</strong>{' '}
            <span className="badge">{REPORT_STATUS_LABEL[r.status]}</span>
            <p className="muted" style={{ margin: '6px 0' }}>
              Dono: {people[r.owner_id]?.display_name ?? 'alguém'} · Denunciado por {people[r.reporter_id]?.display_name ?? 'alguém'} · {fmtDate(r.created_at)} · Motivo: {r.reason}
            </p>
          </div>
        ))
      )}

      <h2>Registro de moderação</h2>
      <p className="muted">Tudo que um administrador fez aqui fica registrado: cada revisão de álbum denunciada e cada decisão.</p>
      {log.length === 0 ? (
        <p className="muted">Nenhuma ação registrada ainda.</p>
      ) : (
        log.map((l) => (
          <div key={l.id} className="card">
            <strong>{MODERATION_ACTION_LABEL[l.action]}</strong>
            <p className="muted" style={{ margin: '6px 0' }}>
              Por {people[l.admin_id]?.display_name ?? 'administrador'} · {fmtDate(l.created_at)}
              {l.detail ? ` · Álbum: “${l.detail}”` : ''}
            </p>
          </div>
        ))
      )}
      <p className="muted">Você está vendo isto porque sua conta é administradora. O primeiro usuário real cadastrado vira admin automaticamente; para dar admin a outra conta, veja o README (seção Moderação).</p>
    </div>
  )
}
