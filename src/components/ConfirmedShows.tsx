import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import UserChip from './UserChip'

export interface ConfirmedShow {
  source: 'call' | 'invite'
  source_id: string
  title: string
  show_date: string
  show_time: string
  city: string
  neighborhood: string
  contractor_id: string
  artist_id: string
  contractor?: { display_name: string; avatar_url: string | null } | null
  artist?: { display_name: string; avatar_url: string | null } | null
}

export async function loadConfirmedShows(): Promise<ConfirmedShow[]> {
  if (!supabase) return []
  const { data, error } = await supabase.rpc('confirmed_shows')
  if (error) return []
  const shows = (data as ConfirmedShow[]) ?? []
  const ids = [...new Set(shows.flatMap((s) => [s.contractor_id, s.artist_id]))]
  const { data: profs } = ids.length
    ? await supabase.from('profiles').select('id, display_name, avatar_url').in('id', ids)
    : { data: [] }
  const byId = new Map(((profs as { id: string; display_name: string; avatar_url: string | null }[]) ?? [])
    .map((p) => [p.id, p]))
  return shows.map((s) => ({
    ...s,
    contractor: byId.get(s.contractor_id) ?? null,
    artist: byId.get(s.artist_id) ?? null,
  }))
}

export const fmtShowDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', {
  weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
})

/** Agenda de shows confirmados — pública, ou só de um perfil. */
export default function ConfirmedShows({
  profileId,
  onViewProfile,
  title = '🎉 Agenda de shows confirmados',
}: {
  profileId?: string
  onViewProfile: (id: string) => void
  title?: string
}) {
  const [shows, setShows] = useState<ConfirmedShow[]>([])
  useEffect(() => { void loadConfirmedShows().then(setShows) }, [])
  const mine = profileId
    ? shows.filter((s) => s.contractor_id === profileId || s.artist_id === profileId)
    : shows
  if (mine.length === 0) return null
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{title}</h3>
      {mine.map((show) => (
        <div key={`${show.source}-${show.source_id}-${show.artist_id}`} style={{ marginTop: 12 }}>
          <strong>{show.title}</strong>
          <div className="muted">
            📅 {fmtShowDate(show.show_date)}{show.show_time ? ` · ${show.show_time}` : ''}
            {(show.neighborhood || show.city) && <> · 📍 {[show.neighborhood, show.city].filter(Boolean).join(', ')}</>}
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            <span className="muted">🎤</span>
            <UserChip userId={show.artist_id} name={show.artist?.display_name ?? 'Músico'}
              avatarUrl={show.artist?.avatar_url} onViewProfile={onViewProfile} />
            <span className="muted">na</span>
            <span className="muted">🎧</span>
            <UserChip userId={show.contractor_id} name={show.contractor?.display_name ?? 'Contratante'}
              avatarUrl={show.contractor?.avatar_url} onViewProfile={onViewProfile} />
          </div>
        </div>
      ))}
    </div>
  )
}
