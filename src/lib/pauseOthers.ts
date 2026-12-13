/**
 * Um player de cada vez: quando um vídeo/player embutido é tocado,
 * os outros do feed pausam. YouTube pausa por mensagem (enablejsapi);
 * Spotify/SoundCloud/Instagram/Vimeo recarregam parados.
 */
let installed = false

export function installPauseOthers() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('blur', () => {
    const active = document.activeElement
    if (!(active instanceof HTMLIFrameElement)) return
    if (!active.classList.contains('ea-embed')) return
    document.querySelectorAll<HTMLIFrameElement>('iframe.ea-embed').forEach((frame) => {
      if (frame === active) return
      if (frame.src.includes('youtube')) {
        frame.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
          '*',
        )
      } else if (frame.dataset.playing === '1') {
        frame.dataset.playing = ''
        const src = frame.src
        frame.src = ''
        frame.src = src
      }
    })
    document.querySelectorAll<HTMLAudioElement>('audio').forEach((a) => a.pause())
    active.dataset.playing = '1' 
  })
}
