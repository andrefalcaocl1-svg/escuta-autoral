import { useState } from 'react'
import { supabase } from '../lib/supabase'

/** Excluir a própria conta de vez (último cartão da aba Perfil). */
export default function DeleteAccount({ name }: { name: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    if (!supabase) return
    if (!window.confirm(`Excluir sua conta ${name} de vez? Álbuns, posts, fotos e conversas somem. Isso não tem volta.`)) return
    if (!window.confirm('Tem certeza mesmo? Não dá para recuperar depois.')) return
    setBusy(true); setError('')
    try {
      const { error } = await supabase.functions.invoke('admin-demo-profiles', {
        body: { action: 'delete_account' },
      })
      if (error) throw error
      await supabase.auth.signOut()
      window.location.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível excluir a conta.')
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>🗑️ Excluir minha conta</h2>
      <p className="muted">Apaga sua conta de vez, com álbuns, posts, fotos e conversas. Não tem volta.</p>
      <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>
        {busy ? 'Excluindo...' : 'Excluir minha conta'}
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  )
}
