import { useEffect, useState } from 'react'
import { fetchNotifications, type NotificationItem } from '../lib/notifications'

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'agora mesmo'
  if (min < 60) return `há ${min} min`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `há ${days} ${days === 1 ? 'dia' : 'dias'}`
  return new Date(iso).toLocaleDateString('pt-BR')
}

export default function Notifications({
  userId,
  onGoTab,
}: {
  userId: string
  onGoTab: (tab: NotificationItem['tab']) => void
}) {
  const [items, setItems] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    void fetchNotifications(userId).then((rows) => {
      setItems(rows)
      setLoading(false)
    })
  }, [userId])

  return (
    <div>
      <h2>Notificações</h2>
      <p className="muted">Curtidas, pedidos, amizades e mensagens — tudo que acontece com você aqui.</p>
      {loading && <p className="muted">Carregando...</p>}
      {!loading && items.length === 0 && (
        <p className="muted">Nada por aqui ainda. Quando alguém curtir suas músicas, pedir acesso aos seus álbuns ou te mandar mensagem, aparece aqui.</p>
      )}
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="card"
          style={{ display: 'flex', gap: 12, alignItems: 'center', width: '100%', textAlign: 'left', cursor: 'pointer' }}
          onClick={() => onGoTab(item.tab)}
        >
          <span style={{ fontSize: 22 }}>{item.icon}</span>
          <span style={{ flex: 1 }}>{item.text}</span>
          <span className="muted" style={{ fontSize: 13 }}>{timeAgo(item.at)}</span>
        </button>
      ))}
    </div>
  )
}
