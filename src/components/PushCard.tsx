import { useEffect, useState } from 'react'
import { enablePush, pushSupported } from '../lib/push'

/** Cartão na aba Perfil: só aparece se as notificações não estiverem ativas. */
export default function PushCard({ userId }: { userId: string }) {
  const [active, setActive] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!pushSupported() || Notification.permission !== 'granted') { setActive(false); return }
    void navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setActive(Boolean(sub)))
      .catch(() => setActive(false))
  }, [])

  if (!pushSupported() || active !== false) return null
  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>🔔 Notificações</h2>
      <p className="muted">Ative para saber na hora de candidaturas, convites e mensagens, com bolinha no ícone do aplicativo.</p>
      <button type="button" onClick={() => {
        localStorage.removeItem('ea-push-dismissed')
        void enablePush(userId).then((ok) => { setActive(ok); setFailed(!ok) })
      }}>
        Ativar notificações
      </button>
      {failed && <p className="muted">Não foi possível ativar. Confira se o celular não bloqueou as notificações do aplicativo.</p>}
    </section>
  )
}
