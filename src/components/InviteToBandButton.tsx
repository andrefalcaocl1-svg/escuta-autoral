import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/** Usando o perfil da banda: chamar um músico para participar dela. */
export default function InviteToBandButton({ bandId, artistId, artistName }: {
  bandId: string; artistId: string; artistName: string
}) {
  const [status, setStatus] = useState<'none' | 'pending' | 'accepted' | 'loading'>('loading')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!supabase) return
    void supabase.from('profile_access').select('status')
      .eq('requester_id', artistId).eq('target_id', bandId).maybeSingle()
      .then(({ data }) => setStatus((data as { status?: string })?.status === 'accepted' ? 'accepted'
        : (data as { status?: string })?.status === 'pending' ? 'pending' : 'none'))
  }, [bandId, artistId])
  if (status === 'loading' || bandId === artistId) return null
  async function invite() {
    if (!supabase) return
    setBusy(true)
    const { error } = await supabase.from('profile_access')
      .insert({ requester_id: artistId, target_id: bandId, status: 'pending', invited: true })
    if (!error) setStatus('pending')
    setBusy(false)
  }
  return (
    <span style={{ marginLeft: 8 }}>
      {status === 'accepted' ? <span className="muted">✅ Já participa da banda</span>
        : status === 'pending' ? <span className="muted">⏳ Convite enviado para {artistName}</span>
        : <button type="button" className="secondary" disabled={busy} onClick={() => void invite()}>🎸 Chamar para participar</button>}
    </span>
  )
}
