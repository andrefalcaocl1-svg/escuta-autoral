import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { enterSharedProfile } from '../lib/demoAdmin'

/** Pedir para usar o perfil de outro artista/banda e, aceito, entrar nele. */
export default function ProfileAccessButton({ userId, profileId, profileName }: {
  userId: string; profileId: string; profileName: string
}) {
  const [status, setStatus] = useState<'none' | 'pending' | 'accepted' | 'loading'>('loading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [viewerIsBand, setViewerIsBand] = useState(false)

  useEffect(() => {
    if (!supabase) return
    void supabase.from('profiles').select('is_band').eq('id', userId).single()
      .then(({ data }) => setViewerIsBand(Boolean((data as { is_band?: boolean })?.is_band)))
    if (userId === profileId) return
    void supabase.from('profile_access').select('status')
      .eq('requester_id', userId).eq('target_id', profileId).maybeSingle()
      .then(({ data }) => setStatus((data as { status?: string })?.status === 'accepted' ? 'accepted'
        : (data as { status?: string })?.status === 'pending' ? 'pending' : 'none'))
  }, [userId, profileId])

  if (userId === profileId || status === 'loading' || viewerIsBand) return null

  async function request() {
    if (!supabase) return
    setBusy(true); setError('')
    const { error } = await supabase.from('profile_access')
      .insert({ requester_id: userId, target_id: profileId, status: 'pending' })
    if (error) setError(error.message)
    else setStatus('pending')
    setBusy(false)
  }

  async function enter() {
    setBusy(true); setError('')
    try { await enterSharedProfile(profileId) } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível entrar.')
      setBusy(false)
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      {status === 'accepted' ? (
        <button type="button" disabled={busy} onClick={() => void enter()}>
          🔀 Usar o perfil de {profileName}
        </button>
      ) : status === 'pending' ? (
        <span className="muted">⏳ Pedido para usar este perfil enviado — aguardando {profileName} aceitar.</span>
      ) : (
        <span className="row" style={{ alignItems: 'center' }}>
          <button type="button" className="secondary" disabled={busy} onClick={() => void request()}>
            🙋 Pedir para usar este perfil
          </button>
          <button type="button" className="secondary" aria-label="O que é pedir para usar este perfil?"
            onClick={() => setShowHelp(!showHelp)}
            style={{ padding: '2px 10px', fontSize: 18 }}>*</button>
        </span>
      )}
      {showHelp && status === 'none' && (
        <p className="muted" style={{ marginTop: 8 }}>
          * Para os integrantes da banda: peça para usar o perfil da banda e, se o dono aceitar, você entra e posta como a banda.
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
