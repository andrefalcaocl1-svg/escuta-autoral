import { useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Botão "Instalar o aplicativo" — aparece quando o navegador permite. */
export default function InstallApp() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem('ea-install-dismissed') === '1',
  )
  const installed = window.matchMedia('(display-mode: standalone)').matches

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setPromptEvent(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  if (installed || dismissed || !promptEvent) return null
  return (
    <div className="card row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <span>📱 <strong>Instale a Escuta Autoral</strong> como aplicativo no seu celular, de graça.</span>
      <span className="row">
        <button
          type="button"
          onClick={() => void (async () => {
            await promptEvent.prompt()
            const choice = await promptEvent.userChoice
            if (choice.outcome === 'accepted') setPromptEvent(null)
          })()}
        >
          Instalar aplicativo
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => { localStorage.setItem('ea-install-dismissed', '1'); setDismissed(true) }}
        >
          Agora não
        </button>
      </span>
    </div>
  )
}
