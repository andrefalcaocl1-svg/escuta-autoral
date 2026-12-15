import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

interface Row { id: string; requester_id: string; target_id: string; status: string; name: string; invited?: boolean; bandName?: string }

/** Pedidos para usar o meu perfil: aceitar, recusar e tirar acesso. */
export default function ProfileAccessRequests({ userId }: { userId: string }) {
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase.from('profile_access').select('id, requester_id, target_id, status, invited')
      .or(`target_id.eq.${userId},and(requester_id.eq.${userId},invited.eq.true)`)
      .order('created_at', { ascending: true })
    const list = (data as { id: string; requester_id: string; target_id: string; status: string; invited?: boolean }[]) ?? []
    const ids = [...new Set(list.flatMap((r) => [r.requester_id, r.target_id]))]
    const { data: profs } = ids.length
      ? await supabase.from('profiles').select('id, display_name').in('id', ids) : { data: [] }
    const byId = new Map(((profs as { id: string; display_name: string }[]) ?? []).map((p) => [p.id, p.display_name]))
    setRows(list.map((r) => ({ ...r, name: byId.get(r.requester_id) ?? 'Usuário', bandName: byId.get(r.target_id) ?? 'banda' })))
  }, [userId])

  useEffect(() => { void load() }, [load])
  if (rows.length === 0) return null

  async function accept(id: string) {
    if (!supabase) return
    const { error } = await supabase.from('profile_access')
      .update({ status: 'accepted', updated_at: new Date().toISOString() }).eq('id', id)
    if (error) setError(error.message); else await load()
  }
  async function remove(id: string) {
    if (!supabase) return
    const { error } = await supabase.from('profile_access').delete().eq('id', id)
    if (error) setError(error.message); else await load()
  }

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>🙋 Quem pode usar meu perfil</h2>
      <p className="muted">
        Se quem pediu é um integrante da sua banda, aceite: ele passa a poder entrar
        e usar este perfil (postar, subir álbuns e mexer no perfil como a banda).
        Se não conhece a pessoa, recuse.
      </p>
      {error && <p className="error">{error}</p>}
      {rows.map((r) => {
        // Convite que a própria banda enviou: quem aceita é o músico, nunca a banda.
        const inviteSentByMe = Boolean(r.invited) && r.target_id === userId
        // Quem criou a banda (primeiro acesso aceito dela) não pode ser tirado.
        const isBandCreator = r.target_id === userId && r.status === 'accepted'
          && rows.find((x) => x.target_id === userId && x.status === 'accepted')?.id === r.id
        return (
        <div key={r.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
          <span><strong>{r.name}</strong>{' '}
            <span className="muted">{r.invited && r.requester_id === userId
              ? (r.status === 'accepted' ? `você participa de ${r.bandName}` : `${r.bandName} chamou você para participar`)
              : inviteSentByMe
                ? (r.status === 'accepted' ? 'participa da banda' : 'convite enviado, aguardando a resposta dele')
                : r.status === 'accepted' ? 'pode usar seu perfil' : 'pediu para usar seu perfil'}</span>
          </span>
          <span className="row">
            {r.status === 'pending' && !inviteSentByMe && <button type="button" onClick={() => void accept(r.id)}>✅ Aceitar</button>}
            {!isBandCreator && (
              <button type="button" className="secondary" onClick={() => void remove(r.id)}>
                {r.status === 'accepted'
                  ? (r.invited && r.requester_id === userId ? 'Sair da banda' : 'Tirar acesso')
                  : inviteSentByMe ? 'Cancelar convite' : 'Recusar'}
              </button>
            )}
          </span>
        </div>
        )
      })}
    </section>
  )
}
