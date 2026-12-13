import { useEffect, useRef, useState } from 'react'
import { resolveImageUrl } from '../lib/supabase'
import { AlbumCoverImage } from './AlbumCover'
import type { Photo } from '../lib/types'

export interface MiniQueue {
  albumTitle: string
  coverPath?: string | null
  tracks: Photo[]
  startIndex?: number
}

/** Manda o álbum para o mini player fixo (continua tocando ao trocar de aba). */
export function playInMiniPlayer(queue: MiniQueue) {
  window.dispatchEvent(new CustomEvent('ea-mini-player', { detail: queue }))
}

export default function MiniPlayer() {
  const [queue, setQueue] = useState<MiniQueue | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    function onPlay(e: Event) {
      const detail = (e as CustomEvent<MiniQueue>).detail
      setQueue(detail)
      setIndex(detail.startIndex ?? 0)
      setPlaying(true)
    }
    window.addEventListener('ea-mini-player', onPlay)
    return () => window.removeEventListener('ea-mini-player', onPlay)
  }, [])

  const current = queue?.tracks[index] ?? null
  const url = current ? resolveImageUrl('album-tracks', current.storage_path) ?? '' : ''

  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !current) return
    if (playing) audio.play().catch(() => setPlaying(false))
    else audio.pause()
  }, [index, url, playing, current])

  // Controles na tela de bloqueio / notificação do celular.
  useEffect(() => {
    if (!('mediaSession' in navigator) || !queue || !current) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.caption || `Faixa ${index + 1}`,
      artist: queue.albumTitle,
      album: queue.albumTitle,
    })
    navigator.mediaSession.setActionHandler('play', () => setPlaying(true))
    navigator.mediaSession.setActionHandler('pause', () => setPlaying(false))
    navigator.mediaSession.setActionHandler('nexttrack', () => next())
    navigator.mediaSession.setActionHandler('previoustrack', () => prev())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, index])

  if (!queue || !current) return null

  function next() {
    if (!queue) return
    if (index + 1 < queue.tracks.length) { setIndex(index + 1); setPlaying(true) }
    else setPlaying(false)
  }
  function prev() {
    if (index > 0) { setIndex(index - 1); setPlaying(true) }
  }

  return (
    <div style={{
      position: 'fixed', left: 8, right: 8, bottom: 8, zIndex: 60,
      background: 'var(--card, #1a1a22)', border: '1px solid var(--accent2, #b45309)',
      borderRadius: 14, padding: '8px 12px', boxShadow: '0 8px 30px rgba(0,0,0,.5)',
      maxWidth: 720, margin: '0 auto',
    }}>
      <audio ref={audioRef} src={url} preload="metadata"
        onEnded={next} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
        <AlbumCoverImage coverPath={queue.coverPath} title={queue.albumTitle} size={40} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            🎵 {current.caption || `Faixa ${index + 1}`}
          </strong>
          <span className="muted" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {queue.albumTitle} · faixa {index + 1} de {queue.tracks.length}
          </span>
        </span>
        <button type="button" className="secondary" aria-label="Fechar player"
          onClick={() => { setPlaying(false); setQueue(null) }}>✕</button>
      </div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 6 }}>
        <button type="button" className="secondary" onClick={prev} aria-label="Faixa anterior">⏮</button>
        <button type="button" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pausar' : 'Tocar'}>
          {playing ? '⏸ Pausar' : '▶ Tocar'}
        </button>
        <button type="button" className="secondary" onClick={next} aria-label="Próxima faixa">⏭</button>
        <button type="button" className="secondary" onClick={() => setExpanded(!expanded)}
          aria-label={expanded ? 'Reduzir lista' : 'Ver faixas'}>{expanded ? '▼ Faixas' : '▲ Faixas'}</button>
      </div>
      {expanded && (
        <div style={{ maxHeight: 220, overflowY: 'auto', marginTop: 8 }}>
          {queue.tracks.map((t, i) => (
            <button key={t.id} type="button" className={i === index ? '' : 'secondary'}
              style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 4 }}
              onClick={() => { setIndex(i); setPlaying(true) }}>
              {i + 1}. {t.caption || `Faixa ${i + 1}`}{i === index && playing ? ' ♪' : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
