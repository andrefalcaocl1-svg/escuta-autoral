import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { mountYouTubePlayer } from '../lib/pauseOthers'

export interface ProfileVideo {
  id: string
  user_id: string
  youtube_id: string
  title: string
  created_at: string
}

/** Extrai o código do vídeo de um link do YouTube (watch, youtu.be, shorts, embed). */
export function youtubeIdFromUrl(url: string): string | null {
  const trimmed = url.trim()
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`)
    const host = parsed.hostname.replace(/^www\.|^m\./, '')
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0]
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v')
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v
      const parts = parsed.pathname.split('/').filter(Boolean)
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null
      }
    }
  } catch {
    return null
  }
  return null
}

/** Player do YouTube embutido: o vídeo abre dentro do site. */
export function YoutubeEmbed({ youtubeId, title }: { youtubeId: string; title?: string }) {
  const boxRef = useRef<HTMLDivElement | null>(null)
  const playerRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    let cleanup: (() => void) | undefined
    let cancelled = false
    if (playerRef.current) {
      void mountYouTubePlayer(playerRef.current, youtubeId).then((fn) => {
        if (cancelled) fn()
        else cleanup = fn
      })
    }
    return () => { cancelled = true; cleanup?.() }
  }, [youtubeId])
  return (
    <div className="youtube-embed" ref={boxRef}>
      <button
        type="button"
        className="embed-fullscreen"
        title="Tela inteira"
        aria-label="Ver em tela inteira"
        onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
          else void boxRef.current?.requestFullscreen?.().catch(() => undefined)
        }}
      >
        ⛶ Tela inteira
      </button>
      <div ref={playerRef} title={title || 'Vídeo do YouTube'} />
    </div>
  )
}

/**
 * Vídeos do YouTube no perfil do artista.
 * Com canEdit, o dono cola o link, dá um título e o vídeo entra no
 * perfil — e também aparece no feed (trigger no banco).
 */
export default function YoutubeVideos({
  profileId,
  canEdit = false,
  ownerName,
}: {
  profileId: string
  canEdit?: boolean
  ownerName?: string
}) {
  const [videos, setVideos] = useState<ProfileVideo[]>([])
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('profile_videos')
      .select('id, user_id, youtube_id, title, created_at')
      .eq('user_id', profileId)
      .order('created_at', { ascending: false })
    if (error) {
      // Tabela ainda não criada no banco: não quebra o perfil.
      setVideos([])
      return
    }
    setVideos((data as ProfileVideo[]) ?? [])
  }, [profileId])

  useEffect(() => { void load() }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setInfo('')
    const youtubeId = youtubeIdFromUrl(url)
    if (!youtubeId) {
      setError('Não reconheci esse link do YouTube. Cole o link do vídeo (youtube.com/watch?v=... ou youtu.be/...).')
      return
    }
    setSaving(true)
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const { error } = await supabase.from('profile_videos').insert({
        user_id: profileId,
        youtube_id: youtubeId,
        title: title.trim(),
      })
      if (error) throw error
      setUrl('')
      setTitle('')
      setInfo('Vídeo adicionado ao seu perfil e ao feed!')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar o vídeo.')
    } finally {
      setSaving(false)
    }
  }

  async function remove(video: ProfileVideo) {
    if (!confirm(`Remover o vídeo "${video.title || 'do YouTube'}" do perfil?`)) return
    if (!supabase) return
    await supabase.from('profile_videos').delete().eq('id', video.id)
    await load()
  }

  if (!canEdit && videos.length === 0) return null

  return (
    <div className="card">
      <h2>📺 Vídeos do YouTube{ownerName ? ` de ${ownerName}` : ''}</h2>
      {canEdit && (
        <>
          <p className="muted">
            Cole o link de um vídeo seu do YouTube: ele abre aqui no seu perfil e também aparece no feed.
          </p>
          {error && <div className="error">{error}</div>}
          {info && <div className="notice">{info}</div>}
          <form onSubmit={add}>
            <label>Link do vídeo no YouTube</label>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Ex.: https://www.youtube.com/watch?v=..."
              required
            />
            <label>Título (opcional)</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: O Mar Espumante — ao vivo"
            />
            <button type="submit" disabled={saving}>{saving ? 'Adicionando...' : 'Adicionar vídeo'}</button>
          </form>
        </>
      )}
      {videos.length === 0 && canEdit && (
        <p className="muted">Você ainda não adicionou vídeos.</p>
      )}
      {videos.map((video) => (
        <div key={video.id} style={{ marginTop: 16 }}>
          {video.title && <strong>{video.title}</strong>}
          <YoutubeEmbed youtubeId={video.youtube_id} title={video.title} />
          {canEdit && (
            <button type="button" className="danger" onClick={() => void remove(video)}>
              Remover vídeo
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
