import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { PROFILE_PUBLIC_COLUMNS, type Profile } from '../lib/types'
import UserChip from './UserChip'
import ProfileAccessButton from './ProfileAccessButton'
import InviteToBandButton from './InviteToBandButton'

type Filter = 'all' | 'artist' | 'contractor'

/** Aba Encontrar: busca simples e completa de artistas e casas. */
export default function FindPeople({ userId, onViewProfile }: {
  userId: string
  onViewProfile: (id: string) => void
}) {
  const [people, setPeople] = useState<Profile[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [city, setCity] = useState('')
  const [style, setStyle] = useState('')
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  const [error, setError] = useState('')
  const [viewerIsBand, setViewerIsBand] = useState(false)

  useEffect(() => {
    if (!supabase) return
    void supabase.from('profiles').select('is_band').eq('id', userId).single()
      .then(({ data }) => setViewerIsBand(Boolean((data as { is_band?: boolean })?.is_band)))
    void supabase.from('profiles').select(PROFILE_PUBLIC_COLUMNS)
      .neq('id', userId).order('display_name', { ascending: true }).limit(500)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setPeople((data as unknown as Profile[]) ?? [])
      })
  }, [userId])

  const cities = useMemo(() => [...new Map(people.map((p) => p.city).filter(Boolean).map((c) => [c!.trim().toLowerCase(), c!.trim()])).values()].sort(), [people])

  const results = people.filter((p) => {
    const type = p.account_type === 'contractor' ? 'contractor' : 'artist'
    if (filter !== 'all' && type !== filter) return false
    if (city && (p.city ?? '').trim().toLowerCase() !== city.trim().toLowerCase()) return false
    if (onlyAvailable && !p.available_for_shows) return false
    const q = query.trim().toLowerCase()
    if (q && !`${p.display_name} ${p.bio ?? ''} ${p.city ?? ''} ${p.styles ?? ''} ${p.instrument ?? ''}`.toLowerCase().includes(q)) return false
    const st = style.trim().toLowerCase()
    if (st && !(p.styles ?? '').toLowerCase().includes(st)) return false
    return true
  })

  return (
    <div>
      <h2>🔎 Encontrar artista ou casa de show</h2>
      <p className="muted">Ache artistas, bandas e casas de show. Toque num nome para ver o perfil e ouvir os álbuns.</p>
      {error && <p className="error">{error}</p>}
      <input value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar por nome, cidade, estilo, instrumento..." />
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
        <button type="button" className={filter === 'all' ? '' : 'secondary'} onClick={() => setFilter('all')}>Todos</button>
        <button type="button" className={filter === 'artist' ? '' : 'secondary'} onClick={() => setFilter('artist')}>🎤 Artistas e bandas</button>
        <button type="button" className={filter === 'contractor' ? '' : 'secondary'} onClick={() => setFilter('contractor')}>🎧 Casas de show</button>
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <select value={city} onChange={(e) => setCity(e.target.value)} style={{ flex: 1, minWidth: 160 }}>
          <option value="">Todas as cidades</option>
          {cities.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input value={style} onChange={(e) => setStyle(e.target.value)}
          placeholder="Estilo (ex.: rock, MPB, samba)" style={{ flex: 1, minWidth: 160 }} />
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14 }}>
        <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} style={{ width: 'auto' }} />
        Só quem está disponível para shows
      </label>
      <p className="muted">{results.length} perfil{results.length === 1 ? '' : 's'} encontrado{results.length === 1 ? '' : 's'}</p>
      {results.length === 0 ? (
        <p className="muted">Ninguém com esses filtros. Tente tirar algum filtro.</p>
      ) : results.map((p) => (
        <section className="card" key={p.id}>
          <UserChip userId={p.id} name={p.display_name || 'Usuário'} avatarUrl={p.avatar_url}
            subtitle={[
              p.account_type === 'contractor' ? '🎧 Casa de show' : '🎤 Artista',
              p.city ? `📍 ${p.city}` : '',
              p.styles ?? '',
              p.available_for_shows ? '🟢 Disponível para shows' : '',
            ].filter(Boolean).join(' · ')}
            onViewProfile={onViewProfile} />
          {p.bio && <p className="muted">{p.bio}</p>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="secondary" onClick={() => onViewProfile(p.id)}>Ver perfil</button>
          </div>
          {p.is_band && (
            <ProfileAccessButton userId={userId} profileId={p.id} profileName={p.display_name || 'Usuário'} />
          )}
          {viewerIsBand && !p.is_band && p.account_type !== 'contractor' && (
            <InviteToBandButton bandId={userId} artistId={p.id} artistName={p.display_name || 'Usuário'} />
          )}
        </section>
      ))}
    </div>
  )
}
