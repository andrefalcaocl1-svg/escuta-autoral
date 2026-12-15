import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

type StepTab = 'feed' | 'galleries' | 'friends' | 'profile' | 'find'

interface Step {
  key: string
  label: string
  hint: string
  tab: StepTab
  done: boolean
}

/**
 * Guia de primeiros passos: aparece para quem ainda não completou o
 * básico (foto, descrição, álbum, músicas, amizades, post no feed) e
 * some sozinho quando tudo estiver feito — ou quando a pessoa tocar
 * em "Agora não" (fica guardado neste aparelho).
 */
export default function Onboarding({
  profile,
  onGoTab,
}: {
  profile: Profile
  onGoTab: (tab: StepTab) => void
}) {
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(`ea-onboarding-hide-${profile.id}`) === '1',
  )

  useEffect(() => {
    if (!supabase || dismissed) return
    const client = supabase
    void (async () => {
      const isContractor = profile.account_type === 'contractor'
      const [{ data: galleries }, { count: friendsCount }, { count: feedCount }, { count: profilePhotosCount }] = await Promise.all([
        client.from('galleries').select('id').eq('owner_id', profile.id),
        client.from('friendships').select('id', { count: 'exact', head: true })
          .or(`requester_id.eq.${profile.id},addressee_id.eq.${profile.id}`).eq('status', 'accepted'),
        client.from('feed_posts').select('id', { count: 'exact', head: true })
          .eq('author_id', profile.id).eq('kind', 'post'),
        client.from('profile_photos').select('id', { count: 'exact', head: true })
          .eq('user_id', profile.id),
      ])
      const { count: bandCount } = await client.from('profile_access')
        .select('id', { count: 'exact', head: true })
        .or(`requester_id.eq.${profile.id},target_id.eq.${profile.id}`)
      const galleryIds = ((galleries as { id: string }[]) ?? []).map((g) => g.id)
      let photosCount = 0
      if (galleryIds.length) {
        const { count } = await client.from('photos')
          .select('id', { count: 'exact', head: true }).in('gallery_id', galleryIds)
        photosCount = count ?? 0
      }
      setSteps(isContractor ? [
        { key: 'avatar', label: 'Coloque a foto ou logo da casa', hint: 'Assim os músicos reconhecem seu espaço', tab: 'profile', done: Boolean(profile.avatar_url) },
        { key: 'bio', label: 'Escreva uma descrição da casa', hint: 'Que tipo de show rola aí, dias e clima do espaço', tab: 'profile', done: Boolean(profile.bio?.trim()) },
        { key: 'ficha', label: 'Preencha a ficha do espaço', hint: 'Tipo de espaço, bairro, cidade, capacidade e estilos que procura', tab: 'profile', done: Boolean(profile.venue_type?.trim() && profile.city?.trim()) },
        { key: 'contato', label: 'Deixe seu contato', hint: 'WhatsApp, Instagram ou e-mail para os músicos falarem com você', tab: 'profile', done: Boolean(profile.whatsapp?.trim() || profile.instagram?.trim() || profile.contact_email?.trim()) },
        { key: 'fotos', label: 'Suba fotos do espaço', hint: 'Palco, pista e shows que já rolaram', tab: 'profile', done: (profilePhotosCount ?? 0) > 0 },
        { key: 'feed', label: 'Poste algo no feed', hint: 'Apresente sua casa para os músicos', tab: 'feed', done: (feedCount ?? 0) > 0 },
      ] : [
        { key: 'avatar', label: 'Coloque uma foto de perfil', hint: 'Assim as pessoas te reconhecem', tab: 'profile', done: Boolean(profile.avatar_url) },
        { key: 'bio', label: 'Escreva uma descrição', hint: 'Seu estilo, sua cidade, seu som', tab: 'profile', done: Boolean(profile.bio?.trim()) },
        { key: 'album', label: 'Crie seu primeiro álbum', hint: 'Ele é público para todo mundo logado', tab: 'galleries', done: galleryIds.length > 0 },
        { key: 'photos', label: 'Suba suas músicas no álbum', hint: 'Todo mundo logado vai poder ouvir e curtir', tab: 'galleries', done: photosCount > 0 },
        { key: 'friends', label: 'Faça amizades', hint: 'Amigos podem conversar com você', tab: 'friends', done: (friendsCount ?? 0) > 0 },
        { key: 'feed', label: 'Poste algo no feed', hint: 'Apresente-se para a comunidade', tab: 'feed', done: (feedCount ?? 0) > 0 },
        { key: 'banda', label: 'É de uma banda? Crie o perfil dela ou peça para usar', hint: 'Na aba Perfil você cria o perfil da banda direto, sem outra conta', tab: 'profile', done: (bandCount ?? 0) > 0 },
      ])
    })()
  }, [profile, dismissed])

  if (dismissed || !steps) return null
  const doneCount = steps.filter((s) => s.done).length
  if (doneCount === steps.length) return null
  const next = steps.find((s) => !s.done)

  return (
    <section className="card" style={{ borderColor: 'var(--accent)' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>👋 Complete seu perfil</h3>
        <span className="muted">{doneCount} de {steps.length}</span>
      </div>
      <div style={{ height: 8, borderRadius: 999, background: 'var(--card2)', margin: '12px 0' }}>
        <div style={{ height: '100%', borderRadius: 999, background: 'var(--accent)', width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      {next && (
        <p style={{ margin: '0 0 12px' }}>
          Próximo passo: <strong>{next.label}</strong> <span className="muted">— {next.hint}</span>
        </p>
      )}
      <div style={{ display: 'grid', gap: 6 }}>
        {steps.map((step) => (
          <button
            key={step.key}
            type="button"
            className="secondary"
            style={{ textAlign: 'left', opacity: step.done ? 0.65 : 1 }}
            onClick={() => onGoTab(step.tab)}
          >
            {step.done ? '✅' : '⬜'} {step.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="secondary"
        style={{ marginTop: 12 }}
        onClick={() => {
          localStorage.setItem(`ea-onboarding-hide-${profile.id}`, '1')
          setDismissed(true)
        }}
      >
        Agora não
      </button>
    </section>
  )
}
