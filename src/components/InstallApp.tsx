import { useEffect, useState } from 'react'
import { enablePush, pushSupported } from '../lib/push'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Botão "Instalar o aplicativo" — aparece quando o navegador permite. */
export default function InstallApp({ userId }: { userId?: string }) {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = useState(
    () => sessionStorage.getItem('ea-install-dismissed') === '1',
  )
  const installed = window.matchMedia('(display-mode: standalone)').matches

  // Fechado, o convite volta a cada 2 minutos.
  useEffect(() => {
    if (!dismissed) return
    const t = window.setTimeout(() => setDismissed(false), 2 * 60 * 1000)
    return () => window.clearTimeout(t)
  }, [dismissed])

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setPromptEvent(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  const [pushState, setPushState] = useState<'idle' | 'on' | 'off'>(
    () => (pushSupported() && Notification.permission === 'granted' ? 'on' : 'idle'),
  )
  const showPush = Boolean(userId) && pushSupported() && Notification.permission === 'default'
    && localStorage.getItem('ea-push-dismissed') !== '1'
  if (showPush && (installed || dismissed)) {
    return (
      <div className="card row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <span>🔔 <strong>Ative as notificações</strong> para saber na hora de candidaturas, convites e mensagens — com bolinha no ícone do aplicativo.</span>
        <span className="row">
          <button type="button" onClick={() => void enablePush(userId as string).then((ok) => setPushState(ok ? 'on' : 'off'))}>
            Ativar notificações
          </button>
          <button type="button" className="secondary"
            onClick={() => { localStorage.setItem('ea-push-dismissed', '1'); setPushState('off') }}>
            Agora não
          </button>
        </span>
        {pushState === 'off' && <span className="muted">Não foi possível ativar neste aparelho.</span>}
      </div>
    )
  }
  if (installed || dismissed) return null
  return (
    <div className="card row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <span>📱 <strong>Instale a Escuta Autoral</strong> como aplicativo no seu celular, de graça.</span>
      <span className="row">
        <button
          type="button"
          onClick={() => void (async () => {
            if (!promptEvent) { window.alert('Para instalar: toque nos três pontinhos do navegador e escolha “Instalar aplicativo” ou “Adicionar à tela inicial”.'); return }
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
          onClick={() => { sessionStorage.setItem('ea-install-dismissed', '1'); setDismissed(true) }}
        >
          Agora não
        </button>
      </span>
    </div>
  )
}
