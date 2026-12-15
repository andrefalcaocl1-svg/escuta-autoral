import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { enterSharedProfile } from '../lib/demoAdmin'

/** Criar o perfil da banda direto, sem outra conta nem outro e-mail. */
export default function CreateBand() {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create() {
    if (!supabase || name.trim().length < 2) return
    setBusy(true); setError('')
    try {
      const { data, error } = await supabase.functions.invoke('admin-demo-profiles', {
        body: { action: 'create_band', name: name.trim() },
      })
      if (error) throw error
      const bandId = (data as { profile?: { id?: string } })?.profile?.id
      if (!bandId) throw new Error('Não foi possível criar o perfil da banda.')
      await enterSharedProfile(bandId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível criar o perfil da banda.')
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>🎸 Criar o perfil da sua banda</h2>
      <p className="muted">
        Sem sair da sua conta e sem outro e-mail: escreva o nome da banda,
        crie o perfil e você já entra nele. Os outros integrantes pedem para
        usar o perfil e você aceita.
      </p>
      <input value={name} onChange={(e) => setName(e.target.value)}
        placeholder="Nome da banda" />
      <button type="button" disabled={busy || name.trim().length < 2} onClick={() => void create()}>
        {busy ? 'Criando...' : 'Criar perfil da banda e entrar'}
      </button>
      {error && <p className="error">{error}</p>}
    </section>
  )
}
