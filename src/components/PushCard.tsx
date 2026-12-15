import { useState } from 'react'
import { enablePush, pushSupported } from '../lib/push'

/** Cartão permanente na aba Perfil para (re)ativar notificações. */
export default function PushCard({ userId }: { userId: string }) {
  const [state, setState] = useState<'idle' | 'on' | 'off'>(
    () => (pushSupported() && Notification.permission === 'granted' ? 'on' : 'idle'),
  )
  if (!pushSupported() || state === 'on') return null
  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>🔔 Notificações</h2>
      {state === 'on' ? (
        <p className="muted">Ativadas neste aparelho — candidaturas, convites e mensagens chegam com bolinha no ícone.</p>
      ) : (
        <>
          <p className="muted">Ative para saber na hora de candidaturas, convites e mensagens, com bolinha no ícone do aplicativo.</p>
          <button type="button" onClick={() => {
            localStorage.removeItem('ea-push-dismissed')
            void enablePush(userId).then((ok) => setState(ok ? 'on' : 'off'))
          }}>
            Ativar notificações
          </button>
          {state === 'off' && <p className="muted">Não foi possível ativar. Confira se o celular não bloqueou as notificações do aplicativo.</p>}
        </>
      )}
    </section>
  )
}
