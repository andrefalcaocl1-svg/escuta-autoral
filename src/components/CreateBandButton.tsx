import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { enterSharedProfile } from '../lib/demoAdmin'

/** Botãozinho 🎸 Banda ao lado da foto, sem poluir o topo. */
export default function CreateBandButton() {
  const [busy, setBusy] = useState(false)
  async function create() {
    if (!supabase || busy) return
    const name = window.prompt('Nome da sua banda:')
    if (!name || name.trim().length < 2) return
    setBusy(true)
    try {
      const { data, error } = await supabase.functions.invoke('admin-demo-profiles', {
        body: { action: 'create_band', name: name.trim() },
      })
      if (error) throw error
      const bandId = (data as { profile?: { id?: string } })?.profile?.id
      if (!bandId) throw new Error('Não foi possível criar o perfil da banda.')
      await enterSharedProfile(bandId)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Não foi possível criar o perfil da banda.')
      setBusy(false)
    }
  }
  return (
    <button type="button" className="badge" style={{ cursor: 'pointer' }}
      title="Criar o perfil da sua banda" onClick={() => void create()}>
      {busy ? '🎸 Criando...' : '🎸 Criar banda'}
    </button>
  )
}
