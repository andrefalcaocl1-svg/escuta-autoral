import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { returnToAdmin } from '../lib/demoAdmin'

/** Excluir o perfil da banda (só aparece dentro do perfil da banda). */
export default function DeleteBand({ bandId, bandName }: { bandId: string; bandName: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    if (!supabase) return
    if (!window.confirm(`Excluir o perfil da banda ${bandName}? Álbuns, posts e fotos dela somem. Isso não tem volta.`)) return
    setBusy(true); setError('')
    try {
      const { error } = await supabase.functions.invoke('admin-demo-profiles', {
        body: { action: 'delete_band', profile_id: bandId },
      })
      if (error) throw error
      await returnToAdmin()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível excluir a banda.')
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>🗑️ Excluir perfil da banda</h2>
      <p className="muted">Apaga o perfil de {bandName}, com álbuns, posts e fotos. Não tem volta.</p>
      <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>
        {busy ? 'Excluindo...' : `Excluir ${bandName}`}
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  )
}
