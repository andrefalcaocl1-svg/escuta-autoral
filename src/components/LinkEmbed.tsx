import { useRef, type ReactNode } from 'react'
import { YoutubeEmbed, youtubeIdFromUrl } from './YoutubeVideos'
import { installPauseOthers } from '../lib/pauseOthers'

/** Moldura com botão de tela inteira para os players embutidos. */
function FullscreenBox({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement | null>(null)
  installPauseOthers()
  return (
    <div className="embed-box" ref={boxRef}>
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
      {children}
    </div>
  )
}

/**
 * Abre o link dentro do feed quando dá: YouTube, Spotify (música,
 * álbum, playlist, artista), SoundCloud, Vimeo e Instagram.
 * Link que não dá para embutir continua como link normal.
 */
/** Desembrulha link de redirecionamento (ex.: l.instagram.com/?u=...). */
export function unwrapUrl(url: string): string {
  let current = url
  for (let i = 0; i < 3; i += 1) {
    try {
      const parsed = new URL(current)
      const host = parsed.hostname.replace(/^www\./, '')
      const inner = parsed.searchParams.get('u') || parsed.searchParams.get('url')
      if ((host.startsWith('l.') || host.includes('redirect')) && inner) {
        current = inner
        continue
      }
    } catch { /* mantém o original */ }
    break
  }
  return current
}

export default function LinkEmbed({ url: rawUrl }: { url: string }) {
  const url = unwrapUrl(rawUrl)
  const youtubeId = youtubeIdFromUrl(url)
  if (youtubeId) return <YoutubeEmbed youtubeId={youtubeId} />

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const host = parsed.hostname.replace(/^www\.|^m\./, '')
  const parts = parsed.pathname.split('/').filter(Boolean)

  if (host === 'open.spotify.com' && parts.length >= 2) {
    const [kind, id] = parts[0] === 'intl-pt' || parts[0].startsWith('intl-')
      ? [parts[1], parts[2]]
      : [parts[0], parts[1]]
    if (['track', 'album', 'playlist', 'artist', 'episode', 'show'].includes(kind) && id) {
      const height = kind === 'track' || kind === 'episode' ? 152 : 352
      return (
        <FullscreenBox>
        <iframe
          title="Spotify"
          className="ea-embed"
          src={`https://open.spotify.com/embed/${kind}/${id}`}
          width="100%"
          height={height}
          style={{ border: 0, borderRadius: 12, marginTop: 10 }}
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
        />
        </FullscreenBox>
      )
    }
  }

  if (host === 'soundcloud.com' && parts.length >= 2) {
    return (
      <FullscreenBox>
      <iframe
        title="SoundCloud"
        className="ea-embed"
        src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&color=%23f0b429`}
        width="100%"
        height={166}
        style={{ border: 0, borderRadius: 12, marginTop: 10 }}
        loading="lazy"
        allow="autoplay"
        allowFullScreen
      />
      </FullscreenBox>
    )
  }

  if (host === 'vimeo.com' && /^\d+$/.test(parts[0] ?? '')) {
    return (
      <FullscreenBox>
      <div className="youtube-embed">
        <iframe
          title="Vimeo"
          className="ea-embed"
          src={`https://player.vimeo.com/video/${parts[0]}`}
          loading="lazy"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
        />
      </div>
      </FullscreenBox>
    )
  }

  if (host === 'instagram.com' && ['p', 'reel', 'tv'].includes(parts[0]) && parts[1]) {
    return (
      <FullscreenBox>
      <iframe
        title="Instagram"
        className="ea-embed"
        src={`https://www.instagram.com/${parts[0]}/${parts[1]}/embed`}
        width="100%"
        height={560}
        style={{ border: 0, borderRadius: 12, marginTop: 10, background: '#fff' }}
        loading="lazy"
        allowFullScreen
      />
      </FullscreenBox>
    )
  }

  return null
}

/** true se o link abre embutido no feed (aí não precisa mostrar o endereço). */
export function canEmbed(rawUrl: string): boolean {
  const url = unwrapUrl(rawUrl)
  if (youtubeIdFromUrl(url)) return true
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\.|^m\./, '')
    const parts = parsed.pathname.split('/').filter(Boolean)
    if (host === 'open.spotify.com') return parts.length >= 2
    if (host === 'soundcloud.com') return parts.length >= 2
    if (host === 'vimeo.com') return /^\d+$/.test(parts[0] ?? '')
    if (host === 'instagram.com') return ['p', 'reel', 'tv'].includes(parts[0]) && Boolean(parts[1])
  } catch {
    return false
  }
  return false
}
