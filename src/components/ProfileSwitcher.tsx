import { useEffect, useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { enterSharedProfile, getAdminReturn, returnToAdmin } from '../lib/demoAdmin'

interface Shared { id: string; name: string; avatar: string | null }

/** Trocar de perfil, leve, perto da foto: perfis que posso usar + voltar. */
export default function ProfileSwitcher({ userId }: { userId: string }) {
  const [shared, setShared] = useState<Shared[]>([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const adminReturn = getAdminReturn()
  const usingShared = Boolean(adminReturn && adminReturn.admin_id !== userId)

  useEffect(() => {
    if (!supabase) return
    const myId = usingShared ? adminReturn!.admin_id : userId
    void supabase.from('profile_access').select('target_id')
      .eq('requester_id', myId).eq('status', 'accepted')
      .then(async ({ data }) => {
        const ids = ((data as { target_id: string }[]) ?? []).map((r) => r.target_id)
          .filter((id) => id !== userId)
        if (!ids.length || !supabase) { setShared([]); return }
        const { data: profs } = await supabase.from('profiles')
          .select('id, display_name, avatar_url').in('id', ids)
        setShared(((profs as { id: string; display_name: string; avatar_url: string | null }[]) ?? [])
          .map((p) => ({ id: p.id, name: p.display_name, avatar: p.avatar_url })))
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  if (!usingShared && shared.length === 0) return null

  async function enter(id: string) {
    setError('')
    try {
      if (usingShared) await returnToAdmin()
      await enterSharedProfile(id)
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível trocar.') }
  }

  return (
    <span style={{ position: 'relative' }}>
      <button type="button" className="badge" style={{ cursor: 'pointer' }}
        title="Trocar de perfil" onClick={() => setOpen(!open)}>
        🔀 Trocar perfil
      </button>
      {open && (
        <span className="card" style={{
          position: 'absolute', right: 0, top: 'calc(100% + 8px)', zIndex: 60,
          minWidth: 220, display: 'block', marginBottom: 0,
        }}>
          {usingShared && (
            <button type="button" className="secondary" style={{ width: '100%', marginBottom: 8, textAlign: 'left' }}
              onClick={() => void returnToAdmin().catch((e) => setError(e instanceof Error ? e.message : 'Erro ao voltar.'))}>
              ← Voltar para {adminReturn!.admin_name}
            </button>
          )}
          {shared.map((p) => (
            <button key={p.id} type="button" className="secondary"
              style={{ width: '100%', marginBottom: 8, textAlign: 'left', display: 'flex', gap: 8, alignItems: 'center' }}
              onClick={() => void enter(p.id)}>
              {p.avatar ? (
                <img className="avatar-sm" src={resolveImageUrl('avatars', p.avatar) ?? ''} alt={p.name} />
              ) : (
                <span className="avatar-sm demo-avatar-fallback">{p.name.slice(0, 1).toUpperCase()}</span>
              )}
              <span>{p.name}</span>
            </button>
          ))}
          {error && <span className="error" style={{ display: 'block' }}>{error}</span>}
        </span>
      )}
    </span>
  )
}
