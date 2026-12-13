import { YoutubeEmbed, youtubeIdFromUrl } from './YoutubeVideos'

/**
 * Abre o link dentro do feed quando dá: YouTube, Spotify (música,
 * álbum, playlist, artista), SoundCloud, Vimeo e Instagram.
 * Link que não dá para embutir continua como link normal.
 */
export default function LinkEmbed({ url }: { url: string }) {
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
        <iframe
          title="Spotify"
          src={`https://open.spotify.com/embed/${kind}/${id}`}
          width="100%"
          height={height}
          style={{ border: 0, borderRadius: 12, marginTop: 10 }}
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        />
      )
    }
  }

  if (host === 'soundcloud.com' && parts.length >= 2) {
    return (
      <iframe
        title="SoundCloud"
        src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&color=%23f0b429`}
        width="100%"
        height={166}
        style={{ border: 0, borderRadius: 12, marginTop: 10 }}
        loading="lazy"
        allow="autoplay"
      />
    )
  }

  if (host === 'vimeo.com' && /^\d+$/.test(parts[0] ?? '')) {
    return (
      <div className="youtube-embed">
        <iframe
          title="Vimeo"
          src={`https://player.vimeo.com/video/${parts[0]}`}
          loading="lazy"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
        />
      </div>
    )
  }

  if (host === 'instagram.com' && ['p', 'reel', 'tv'].includes(parts[0]) && parts[1]) {
    return (
      <iframe
        title="Instagram"
        src={`https://www.instagram.com/${parts[0]}/${parts[1]}/embed`}
        width="100%"
        height={560}
        style={{ border: 0, borderRadius: 12, marginTop: 10, background: '#fff' }}
        loading="lazy"
        allowFullScreen
      />
    )
  }

  return null
}

/** true se o link abre embutido no feed (aí não precisa mostrar o endereço). */
export function canEmbed(url: string): boolean {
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
