import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/**
 * Casa de show ↔ produtor/empresário: em todo lugar onde um perfil
 * aparece para o outro, este botão manda a solicitação de participar
 * do perfil da casa (igual à participação numa banda).
 */
export default function HouseProducerButton({
  userId, profileId, profileName, profileType,
}: {
  userId: string
  profileId: string
  profileName: string
  profileType?: string | null
}) {
  const [viewerType, setViewerType] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!supabase || userId === profileId) return
    void supabase.from('profiles').select('account_type').eq('id', userId).single()
      .then(({ data }) => setViewerType((data as { account_type?: string })?.account_type ?? ''))
  }, [userId, profileId])

  const houseInvites = viewerType === 'contractor' && profileType === 'producer'
  const producerRequests = viewerType === 'producer' && profileType === 'contractor'
  if (!houseInvites && !producerRequests) return null

  async function send() {
    if (!supabase) return
    setState('sending'); setMessage('')
    try {
      let projectId = ''
      if (houseInvites) {
        const { data: me } = await supabase.from('profiles').select('display_name, city').eq('id', userId).single()
        let { data: team } = await supabase.from('projects').select('id')
          .eq('owner_id', userId).eq('kind', 'venue').limit(1).maybeSingle()
        if (!team) {
          const { data: created, error } = await supabase.from('projects').insert({
            owner_id: userId, kind: 'venue',
            name: (me as { display_name?: string })?.display_name || 'Minha casa',
            description: 'Equipe da casa', city: (me as { city?: string })?.city || '',
          }).select('id').single()
          if (error) throw error
          team = created
        }
        projectId = (team as { id: string }).id
      } else {
        const { data: team } = await supabase.from('projects').select('id')
          .eq('owner_id', profileId).eq('kind', 'venue').limit(1).maybeSingle()
        if (!team) {
          setState('error')
          setMessage('Esta casa ainda não criou a equipe dela em 🎸 Projetos.')
          return
        }
        projectId = (team as { id: string }).id
      }
      const { error } = await supabase.from('project_members').insert({
        project_id: projectId,
        user_id: houseInvites ? profileId : userId,
        role: 'member', status: 'pending',
        source: houseInvites ? 'invite' : 'request',
      })
      if (error) throw error
      setState('sent')
      setMessage(`Solicitação enviada para ${profileName}!`)
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Não consegui enviar.'
      setState('error')
      setMessage(text.includes('duplicate') ? 'Já existe uma solicitação ou participação entre vocês.' : text)
    }
  }

  return (
    <span>
      <button type="button" disabled={state === 'sending' || state === 'sent'} onClick={() => void send()}>
        {state === 'sent' ? '✅ Solicitação enviada'
          : houseInvites ? '🎛️ Convidar para produzir os eventos da casa'
          : '🎛️ Quero produzir os eventos desta casa'}
      </button>
      {message && <span className="muted" style={{ display: 'block' }}>{message}</span>}
    </span>
  )
}
