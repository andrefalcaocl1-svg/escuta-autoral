/**
 * Um player de cada vez: quando um vídeo do YouTube começa a tocar,
 * todos os outros players embutidos (e o player do álbum) pausam.
 * Usa a API oficial do YouTube para saber quando um vídeo toca.
 */

interface YTPlayer {
  pauseVideo: () => void
  destroy: () => void
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement,
        opts: {
          videoId: string
          playerVars?: Record<string, unknown>
          events?: { onStateChange?: (e: { data: number }) => void }
        },
      ) => YTPlayer
      PlayerState: { PLAYING: number }
    }
    onYouTubeIframeAPIReady?: () => void
  }
}

const players = new Set<YTPlayer>()
let apiPromise: Promise<void> | null = null

function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve()
  if (apiPromise) return apiPromise
  apiPromise = new Promise((resolve) => {
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve()
    }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    document.head.appendChild(script)
  })
  return apiPromise
}

function pauseEverythingExcept(current: YTPlayer | null) {
  players.forEach((player) => {
    if (player !== current) {
      try { player.pauseVideo() } catch { /* player já destruído */ }
    }
  })
  document.querySelectorAll<HTMLIFrameElement>('iframe.ea-embed[data-playing="1"]').forEach((frame) => {
    frame.dataset.playing = ''
    const src = frame.src
    frame.src = ''
    frame.src = src
  })
  document.querySelectorAll<HTMLAudioElement>('audio').forEach((a) => a.pause())
}

/** Cria o player do YouTube dentro do elemento e registra no controle. */
export async function mountYouTubePlayer(el: HTMLElement, youtubeId: string): Promise<() => void> {
  await loadYouTubeApi()
  if (!window.YT) return () => undefined
  let player: YTPlayer | null = null
  player = new window.YT.Player(el, {
    videoId: youtubeId,
    playerVars: { rel: 0 },
    events: {
      onStateChange: (e) => {
        if (e.data === window.YT?.PlayerState.PLAYING) pauseEverythingExcept(player)
      },
    },
  })
  players.add(player)
  return () => {
    players.delete(player as YTPlayer)
    try { player?.destroy() } catch { /* já destruído */ }
  }
}

let installed = false

/** Players que não são YouTube: ao clicar neles, pausa os vídeos. */
export function installPauseOthers() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('blur', () => {
    const active = document.activeElement
    if (!(active instanceof HTMLIFrameElement)) return
    if (!active.classList.contains('ea-embed')) return
    pauseEverythingExcept(null)
    active.dataset.playing = '1'
  })
}
