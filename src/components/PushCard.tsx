import { useEffect, useState } from 'react'
import { enablePush, pushSupported } from '../lib/push'
import { supabase } from '../lib/supabase'

/** Cartão na aba Perfil: ativar/desativar notificações neste aparelho. */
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

  if (!pushSupported() || active === null) return null

  async function disable() {
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        if (supabase) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        await sub.unsubscribe()
      }
      setActive(false)
    } catch { setFailed(true) }
  }

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>🔔 Notificações</h2>
      {active ? (
        <>
          <p className="muted">Ativadas neste aparelho — candidaturas, convites e mensagens chegam com bolinha no ícone.</p>
          <button type="button" className="secondary" onClick={() => void disable()}>
            Desativar notificações
          </button>
        </>
      ) : (
        <>
          <p className="muted">Ative para saber na hora de candidaturas, convites e mensagens, com bolinha no ícone do aplicativo.</p>
          <button type="button" onClick={() => {
            localStorage.removeItem('ea-push-dismissed')
            void enablePush(userId).then((ok) => { setActive(ok); setFailed(!ok) })
          }}>
            Ativar notificações
          </button>
        </>
      )}
      {failed && <p className="muted">Não foi possível. Confira se o celular não bloqueou as notificações do aplicativo.</p>}
    </section>
  )
}
