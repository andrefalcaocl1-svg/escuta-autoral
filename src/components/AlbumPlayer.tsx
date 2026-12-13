import { useEffect, useRef, useState } from 'react'
import { formatDuration, resolveImageUrl, supabase } from '../lib/supabase'
import type { Photo } from '../lib/types'
import PhotoReactions from './PhotoReactions'
import ReportButton from './ReportButton'
import { AlbumCoverImage } from './AlbumCover'
import { playInMiniPlayer } from './MiniPlayer'

/**
 * Player do álbum: toca todas as faixas em sequência.
 * - "▶ Tocar o álbum" começa da primeira faixa e segue sozinho até o fim;
 * - tocar numa faixa da lista toca aquela faixa e continua pelas seguintes;
 * - anterior/próxima, pausar/continuar, barra de progresso (dá para arrastar),
 *   repetir o álbum e aleatório.
 * As faixas são as linhas da tabela photos (media_type='audio'); a legenda
 * guardada é o título da música.
 */
export default function AlbumPlayer({
  tracks,
  userId,
  albumId,
  albumTitle,
  ownerId,
  onDeleteTrack,
  onRemoveTrack,
  removeLabel = 'Excluir',
  coverPath,
  onReorderTracks,
}: {
  tracks: Photo[]
  /** Logado: mostra o coração de curtida em cada faixa. */
  userId?: string
  albumId?: string
  albumTitle?: string
  ownerId?: string
  /** Dono do álbum: botão de excluir em cada faixa. */
  onDeleteTrack?: (track: Photo) => void | Promise<void>
  /** Moderação: botão de remover em cada faixa. */
  onRemoveTrack?: (track: Photo) => void | Promise<void>
  removeLabel?: string
  /** Capa do álbum (caminho no Storage). */
  coverPath?: string | null
  /** Dono do álbum: arrastar as faixas para mudar a ordem. */
  onReorderTracks?: (tracks: Photo[]) => void | Promise<void>
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState<number | null>(null)
  const [repeat, setRepeat] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [error, setError] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  // Editar o nome da música clicando em cima (só o dono do álbum).
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [renamed, setRenamed] = useState<Record<string, string>>({})
  const trackName = (track: Photo, i: number) => renamed[track.id] ?? track.caption ?? `Faixa ${i + 1}`
  async function saveTrackName(track: Photo) {
    const name = editingName.trim()
    setEditingId(null)
    if (!name || !supabase) return
    const { error } = await supabase.from('photos').update({ caption: name }).eq('id', track.id)
    if (!error) setRenamed((prev) => ({ ...prev, [track.id]: name }))
  }

  const current = tracks[index] ?? null
  const currentUrl = current ? resolveImageUrl('album-tracks', current.storage_path) ?? '' : ''

  // Se a lista encolher (faixa excluída), não deixa o índice fora dela.
  useEffect(() => {
    if (index >= tracks.length) setIndex(Math.max(0, tracks.length - 1))
  }, [tracks.length, index])

  function playAt(i: number) {
    setError('')
    setIndex(i)
    setCurrentTime(0)
    // O play acontece no efeito abaixo, depois que o src trocar.
    setPlaying(true)
  }

  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !current) return
    if (playing) {
      audio.play().catch(() => {
        setPlaying(false)
        setError('Não consegui tocar esta faixa. Confira se o arquivo de áudio está válido.')
      })
    } else {
      audio.pause()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, currentUrl, playing])

  function next(auto = false) {
    if (tracks.length === 0) return
    if (shuffle && tracks.length > 1) {
      let i = index
      while (i === index) i = Math.floor(Math.random() * tracks.length)
      playAt(i)
      return
    }
    if (index + 1 < tracks.length) {
      playAt(index + 1)
    } else if (auto && repeat) {
      playAt(0)
    } else if (auto) {
      setPlaying(false)
      setCurrentTime(0)
    } else {
      playAt(0)
    }
  }

  function prev() {
    const audio = audioRef.current
    // Como nos players de música: se já tocou mais de 3s, volta ao início
    // da faixa; senão, vai para a faixa anterior.
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      setCurrentTime(0)
      return
    }
    playAt(index > 0 ? index - 1 : tracks.length - 1)
  }

  if (tracks.length === 0) {
    return <p className="muted">Este álbum ainda não tem músicas.</p>
  }

  const totalDuration = tracks.reduce((sum, t) => sum + (t.duration_seconds ?? 0), 0)
  const shownDuration = duration ?? current?.duration_seconds ?? null

  return (
    <div className="card album-player">
      <div className="album-player-head">
        <AlbumCoverImage coverPath={coverPath} title={albumTitle} size={64} />
        <div>
          <strong>{albumTitle || 'Álbum'}</strong>
          <div className="muted">
            {tracks.length} {tracks.length === 1 ? 'faixa' : 'faixas'}
            {totalDuration > 0 ? ` · ${formatDuration(totalDuration)} no total` : ''}
          </div>
          <div className="muted">
            {playing || currentTime > 0
              ? `Tocando ${index + 1} de ${tracks.length}: ${current?.caption || `Faixa ${index + 1}`}`
              : 'Aperte o play para ouvir o álbum inteiro, faixa por faixa.'}
          </div>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <audio
        ref={audioRef}
        src={currentUrl}
        preload="metadata"
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          setDuration(Number.isFinite(d) ? d : null)
        }}
        onEnded={() => next(true)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />

      <div className="album-player-controls">
        <button type="button" className="secondary" onClick={prev} aria-label="Faixa anterior">⏮</button>
        <button
          type="button"
          className="album-play"
          onClick={() => (playing ? setPlaying(false) : playAt(index))}
          aria-label={playing ? 'Pausar' : 'Tocar o álbum'}
        >
          {playing ? '⏸ Pausar' : '▶ Tocar o álbum'}
        </button>
        <button type="button" className="secondary" onClick={() => next()} aria-label="Próxima faixa">⏭</button>
        <button
          type="button"
          className="secondary"
          title="Continuar ouvindo ao trocar de aba"
          onClick={() => {
            setPlaying(false)
            playInMiniPlayer({ albumTitle: albumTitle || 'Álbum', coverPath, tracks, startIndex: index })
          }}
        >
          🎧 Mini player
        </button>
        <button
          type="button"
          className={shuffle ? '' : 'secondary'}
          onClick={() => setShuffle(!shuffle)}
          aria-pressed={shuffle}
          title="Tocar em ordem aleatória"
        >
          🔀
        </button>
        <button
          type="button"
          className={repeat ? '' : 'secondary'}
          onClick={() => setRepeat(!repeat)}
          aria-pressed={repeat}
          title="Repetir o álbum quando acabar"
        >
          🔁
        </button>
      </div>

      <div className="album-progress">
        <span>{formatDuration(currentTime) ?? '0:00'}</span>
        <input
          type="range"
          min={0}
          max={shownDuration ?? 0}
          step={0.1}
          value={Math.min(currentTime, shownDuration ?? 0)}
          disabled={!shownDuration}
          aria-label="Progresso da faixa"
          onChange={(e) => {
            const value = Number(e.target.value)
            setCurrentTime(value)
            if (audioRef.current) audioRef.current.currentTime = value
          }}
        />
        <span>{formatDuration(shownDuration) ?? '–:––'}</span>
      </div>

      {onReorderTracks && tracks.length > 1 && (
        <p className="muted">Para mudar a ordem das faixas, arraste pelo ⠿ (ou use as setas ↑ ↓). Para editar o nome de uma música, clique em cima do nome ✏️.</p>
      )}
      <ol className="track-list">
        {tracks.map((track, i) => (
          <li
            key={track.id}
            className={`${i === index && (playing || currentTime > 0) ? 'track active' : 'track'}${overIndex === i && dragIndex !== null && dragIndex !== i ? ' track-over' : ''}`}
            onDragOver={onReorderTracks ? (e) => { e.preventDefault(); setOverIndex(i) } : undefined}
            onDrop={onReorderTracks ? (e) => {
              e.preventDefault()
              if (dragIndex !== null && dragIndex !== i) {
                const next = [...tracks]
                const [moved] = next.splice(dragIndex, 1)
                next.splice(i, 0, moved)
                void onReorderTracks(next)
              }
              setDragIndex(null)
              setOverIndex(null)
            } : undefined}
          >
            {onReorderTracks && (
              <span
                className="track-drag"
                draggable
                title="Arraste para mudar a ordem"
                aria-label="Arraste para mudar a ordem"
                onDragStart={(e) => { setDragIndex(i); e.dataTransfer.effectAllowed = 'move' }}
                onDragEnd={() => { setDragIndex(null); setOverIndex(null) }}
              >
                ⠿
              </span>
            )}
            <span className="track-main">
              <button type="button" className="track-number-btn" onClick={() => playAt(i)} aria-label={`Tocar ${trackName(track, i)}`}>
                <span className="track-number">{i === index && playing ? '▶' : i + 1}</span>
              </button>
              {editingId === track.id ? (
                <input
                  className="track-name-input"
                  value={editingName}
                  autoFocus
                  onChange={(e) => setEditingName(e.target.value)}
                  onBlur={() => void saveTrackName(track)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveTrackName(track)
                    if (e.key === 'Escape') setEditingId(null)
                  }}
                />
              ) : onReorderTracks ? (
                <button
                  type="button"
                  className="track-title-btn"
                  title="Clique para editar o nome da música"
                  onClick={() => { setEditingId(track.id); setEditingName(trackName(track, i)) }}
                >
                  <span className="track-title">{trackName(track, i)}</span> <span className="muted">✏️</span>
                </button>
              ) : (
                <button type="button" className="track-title-btn" onClick={() => playAt(i)}>
                  <span className="track-title">{trackName(track, i)}</span>
                </button>
              )}
              <span className="muted">{formatDuration(track.duration_seconds) ?? ''}</span>
            </span>
            <span className="track-actions">
              {onReorderTracks && (
                <>
                  <button type="button" className="secondary" disabled={i === 0} aria-label="Mover faixa para cima" onClick={() => { const next = [...tracks]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; void onReorderTracks(next) }}>↑</button>
                  <button type="button" className="secondary" disabled={i === tracks.length - 1} aria-label="Mover faixa para baixo" onClick={() => { const next = [...tracks]; [next[i + 1], next[i]] = [next[i], next[i + 1]]; void onReorderTracks(next) }}>↓</button>
                </>
              )}
              {userId && <PhotoReactions photoId={track.id} userId={userId} />}
              {onDeleteTrack && (
                <button type="button" className="secondary" onClick={() => void onDeleteTrack(track)}>
                  Excluir
                </button>
              )}
              {onRemoveTrack && (
                <button type="button" className="danger" onClick={() => void onRemoveTrack(track)}>
                  {removeLabel}
                </button>
              )}
              {userId && albumId && ownerId && ownerId !== userId && (
                <ReportButton
                  galleryId={albumId}
                  galleryTitle={albumTitle ?? 'Álbum'}
                  ownerId={ownerId}
                  userId={userId}
                  photoId={track.id}
                  photoCaption={track.caption}
                />
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
