import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import UserChip from './UserChip'
import ConfirmedShows, { loadConfirmedShows, type ConfirmedShow } from './ConfirmedShows'
import HouseProducerButton from './HouseProducerButton'

interface ShowCall {
  id: string
  contractor_id: string
  title: string
  show_date: string
  show_time: string
  city: string
  neighborhood: string
  fee: string
  styles: string
  format: string
  description: string
  status: 'open' | 'closed'
  created_at: string
  contractor?: { display_name: string; avatar_url: string | null } | null
}

interface Invite {
  id: string
  contractor_id: string
  artist_id: string
  show_date: string
  show_time: string
  fee: string
  message: string
  status: 'pending' | 'accepted' | 'rejected'
  created_at: string
  updated_at: string
  other?: { display_name: string; avatar_url: string | null; city?: string } | null
}

interface ArtistResult {
  id: string
  display_name: string
  avatar_url: string | null
  city?: string
  styles?: string
  format?: string
  repertoire?: string
  available_for_shows?: boolean
}

interface Application {
  id: string
  call_id: string
  artist_id: string
  message: string
  status: 'pending' | 'accepted' | 'rejected'
  created_at: string
  artist?: { display_name: string; avatar_url: string | null; city?: string } | null
}

/**
 * Chamadas de show: o contratante posta a vaga (data, cachê, estilo,
 * formato) e os músicos se candidatam com um clique. O contratante
 * vê quem se candidatou, abre o perfil para ouvir o álbum e aceita
 * ou recusa. O músico acompanha o status das candidaturas dele.
 */
export default function ShowCalls({
  userId,
  accountType,
  onViewProfile,
}: {
  userId: string
  accountType: 'artist' | 'contractor' | 'producer'
  onViewProfile: (id: string) => void
}) {
  const [calls, setCalls] = useState<ShowCall[]>([])
  const [applications, setApplications] = useState<Application[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [artists, setArtists] = useState<ArtistResult[]>([])
  const [searchCity, setSearchCity] = useState('')
  const [searchStyle, setSearchStyle] = useState('')
  const [onlyAvailable, setOnlyAvailable] = useState(true)
  const [searchRepertoire, setSearchRepertoire] = useState('')
  const [contractors, setContractors] = useState<(ArtistResult & { venue_type?: string; neighborhood?: string; styles?: string; is_verified?: boolean })[]>([])
  const [searchContractorCity, setSearchContractorCity] = useState('')
  const [confirmed, setConfirmed] = useState<ConfirmedShow[]>([])
  const [myRatings, setMyRatings] = useState<Record<string, number>>({})
  const [ratingDraft, setRatingDraft] = useState<Record<string, { stars: number; comment: string }>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState('')
  const [applyMessage, setApplyMessage] = useState<Record<string, string>>({})
  const [form, setForm] = useState({
    title: '', show_date: '', show_time: '', city: '', neighborhood: '',
    fee: '', styles: '', format: '', description: '',
  })

  const load = useCallback(async () => {
    if (!supabase) return
    const [callsRes, appsRes, invitesRes, artistsRes] = await Promise.all([
      supabase.from('show_calls').select('*').order('show_date', { ascending: true }),
      supabase.from('show_applications').select('*').order('created_at', { ascending: false }),
      supabase.from('show_invites').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles')
        .select('id, display_name, avatar_url, city, styles, format, repertoire, available_for_shows')
        .eq('account_type', 'artist').neq('id', userId).limit(200),
    ])
    if (callsRes.error) {
      setError('As chamadas ainda não estão ativas no banco. Avise o administrador.')
      setLoading(false)
      return
    }
    const rawCalls = (callsRes.data as ShowCall[]) ?? []
    const rawApps = (appsRes.data as Application[]) ?? []
    const rawInvites = (invitesRes.data as Invite[]) ?? []
    setArtists((artistsRes.data as ArtistResult[]) ?? [])
    const [{ data: contractorRows }, confirmedShows, { data: ratingRows }] = await Promise.all([
      supabase.from('profiles')
        .select('id, display_name, avatar_url, city, venue_type, neighborhood, styles, is_verified')
        .eq('account_type', 'contractor').neq('id', userId).limit(200),
      loadConfirmedShows(),
      supabase.from('show_ratings').select('source, source_id, stars').eq('reviewer_id', userId),
    ])
    setContractors((contractorRows as typeof contractors) ?? [])
    setConfirmed(confirmedShows)
    setMyRatings(Object.fromEntries(((ratingRows as { source: string; source_id: string; stars: number }[]) ?? [])
      .map((r) => [`${r.source}-${r.source_id}`, r.stars])))
    const ids = [...new Set([
      ...rawCalls.map((c) => c.contractor_id),
      ...rawApps.map((a) => a.artist_id),
      ...rawInvites.map((i) => (i.contractor_id === userId ? i.artist_id : i.contractor_id)),
    ])]
    const { data: profs } = ids.length
      ? await supabase.from('profiles').select('id, display_name, avatar_url, city').in('id', ids)
      : { data: [] }
    const byId = new Map(((profs as { id: string; display_name: string; avatar_url: string | null; city?: string }[]) ?? [])
      .map((p) => [p.id, p]))
    setCalls(rawCalls.map((c) => ({ ...c, contractor: byId.get(c.contractor_id) ?? null })))
    setApplications(rawApps.map((a) => ({ ...a, artist: byId.get(a.artist_id) ?? null })))
    setInvites(rawInvites.map((i) => ({
      ...i,
      other: byId.get(i.contractor_id === userId ? i.artist_id : i.contractor_id) ?? null,
    })))
    setLoading(false)
  }, [userId])

  useEffect(() => { void load() }, [load])

  async function createCall(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy('create'); setError(''); setInfo('')
    const { error } = await supabase.from('show_calls').insert({
      contractor_id: userId,
      title: form.title.trim(),
      show_date: form.show_date,
      show_time: form.show_time,
      city: form.city.trim(),
      neighborhood: form.neighborhood.trim(),
      fee: form.fee.trim(),
      styles: form.styles.trim(),
      format: form.format.trim(),
      description: form.description.trim(),
    })
    setBusy('')
    if (error) { setError(error.message); return }
    setForm({ title: '', show_date: '', show_time: '', city: '', neighborhood: '', fee: '', styles: '', format: '', description: '' })
    setInfo('Chamada publicada! Os músicos já podem se candidatar.')
    await load()
  }

  async function apply(call: ShowCall) {
    if (!supabase) return
    setBusy(call.id); setError('')
    const { error } = await supabase.from('show_applications').insert({
      call_id: call.id,
      artist_id: userId,
      message: (applyMessage[call.id] ?? '').trim(),
    })
    setBusy('')
    if (error) { setError(error.message); return }
    setInfo(`Candidatura enviada para “${call.title}”!`)
    await load()
  }

  async function withdraw(app: Application) {
    if (!supabase || !confirm('Desistir desta candidatura?')) return
    await supabase.from('show_applications').delete().eq('id', app.id)
    await load()
  }

  async function decide(app: Application, status: 'accepted' | 'rejected') {
    if (!supabase) return
    setBusy(app.id)
    await supabase.from('show_applications').update({ status, updated_at: new Date().toISOString() }).eq('id', app.id)
    setBusy('')
    await load()
  }

  async function decideInvite(invite: Invite, status: 'accepted' | 'rejected') {
    if (!supabase) return
    setBusy(invite.id)
    await supabase.from('show_invites')
      .update({ status, updated_at: new Date().toISOString() }).eq('id', invite.id)
    setBusy('')
    await load()
  }

  async function rate(show: ConfirmedShow) {
    if (!supabase) return
    const key = `${show.source}-${show.source_id}`
    const draft = ratingDraft[key]
    if (!draft?.stars) { setError('Escolha de 1 a 5 estrelas para avaliar.'); return }
    const reviewed_id = show.contractor_id === userId ? show.artist_id : show.contractor_id
    const { error } = await supabase.from('show_ratings').insert({
      source: show.source, source_id: show.source_id,
      reviewer_id: userId, reviewed_id,
      stars: draft.stars, comment: draft.comment.trim(),
    })
    if (error) { setError(error.message); return }
    setInfo('Avaliação enviada. Obrigado!')
    await load()
  }

  async function toggleCall(call: ShowCall) {
    if (!supabase) return
    await supabase.from('show_calls')
      .update({ status: call.status === 'open' ? 'closed' : 'open' }).eq('id', call.id)
    await load()
  }

  async function deleteCall(call: ShowCall) {
    if (!supabase || !confirm(`Excluir a chamada “${call.title}”?`)) return
    await supabase.from('show_calls').delete().eq('id', call.id)
    await load()
  }

  const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', {
    weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
  })
  const statusLabel = { pending: '⏳ Aguardando resposta', accepted: '✅ Aceito! Bom show!', rejected: 'Recusado desta vez' }

  const openCalls = calls.filter((c) => c.status === 'open')
  const myCalls = calls.filter((c) => c.contractor_id === userId)
  const myApps = applications.filter((a) => a.artist_id === userId)

  return (
    <div>
      <h2>📣 Chamadas de show</h2>
      <p className="muted">
        {accountType === 'contractor'
          ? 'Poste a vaga do seu espaço e receba candidaturas dos músicos da rede.'
          : 'Vagas abertas pelos contratantes: candidate-se com um clique e acompanhe a resposta.'}
      </p>
      {error && <div className="error">{error}</div>}
      {info && <div className="notice">{info}</div>}

      {accountType === 'contractor' && (
        <form className="card" onSubmit={createCall}>
          <h3 style={{ marginTop: 0 }}>Nova chamada</h3>
          <label>Título</label>
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Ex.: Duo de MPB para sexta à noite" />
          <div className="row">
            <div style={{ flex: 1 }}>
              <label>Data do show</label>
              <input type="date" required value={form.show_date} onChange={(e) => setForm({ ...form, show_date: e.target.value })} />
            </div>
            <div style={{ flex: 1 }}>
              <label>Horário</label>
              <input value={form.show_time} onChange={(e) => setForm({ ...form, show_time: e.target.value })} placeholder="Ex.: 20h às 23h" />
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1 }}>
              <label>Cidade</label>
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Ex.: Rio de Janeiro, RJ" />
            </div>
            <div style={{ flex: 1 }}>
              <label>Bairro</label>
              <input value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} placeholder="Ex.: Lapa" />
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1 }}>
              <label>Cachê</label>
              <input value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} placeholder="Ex.: R$ 800 + consumação" />
            </div>
            <div style={{ flex: 1 }}>
              <label>Formato</label>
              <input value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })} placeholder="Ex.: solo, duo, banda" />
            </div>
          </div>
          <label>Estilos</label>
          <input value={form.styles} onChange={(e) => setForm({ ...form, styles: e.target.value })} placeholder="Ex.: MPB autoral, samba" />
          <label>Detalhes</label>
          <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Som da casa, duração, passagem de som, o que mais o músico precisa saber..." />
          <button type="submit" disabled={busy === 'create'}>
            {busy === 'create' ? 'Publicando...' : 'Publicar chamada'}
          </button>
        </form>
      )}

      {invites.length > 0 && (
        <>
          <h3>{accountType === 'contractor' ? 'Convites que enviei' : 'Convites para tocar'}</h3>
          {invites.map((invite) => (
            <div className="card" key={invite.id}>
              <UserChip userId={invite.contractor_id === userId ? invite.artist_id : invite.contractor_id}
                name={invite.other?.display_name ?? 'Usuário'} avatarUrl={invite.other?.avatar_url}
                onViewProfile={onViewProfile} />
              <span className="badge ok" style={{ marginLeft: 8 }}>{statusLabel[invite.status]}</span>
              <div className="muted">
                📅 {fmtDate(invite.show_date)}{invite.show_time ? ` · ${invite.show_time}` : ''}
                {invite.fee ? ` · 💰 ${invite.fee}` : ''}
              </div>
              {invite.message && <p style={{ whiteSpace: 'pre-wrap' }}>“{invite.message}”</p>}
              {accountType === 'artist' && invite.status === 'pending' && (
                <div className="row">
                  <button type="button" disabled={busy === invite.id} onClick={() => void decideInvite(invite, 'accepted')}>✅ Aceitar convite</button>
                  <button type="button" className="danger" disabled={busy === invite.id} onClick={() => void decideInvite(invite, 'rejected')}>Recusar</button>
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {accountType === 'contractor' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🔎 Buscar músicos</h3>
          <div className="row">
            <input value={searchCity} onChange={(e) => setSearchCity(e.target.value)} placeholder="Cidade (ex.: Rio)" style={{ flex: 1 }} />
            <input value={searchStyle} onChange={(e) => setSearchStyle(e.target.value)} placeholder="Estilo (ex.: MPB)" style={{ flex: 1 }} />
          </div>
          <div className="row">
            <button type="button" className={searchRepertoire === '' ? '' : 'secondary'} onClick={() => setSearchRepertoire('')}>Todos</button>
            <button type="button" className={searchRepertoire === 'autoral' ? '' : 'secondary'} onClick={() => setSearchRepertoire('autoral')}>✍️ Autoral</button>
            <button type="button" className={searchRepertoire === 'cover' ? '' : 'secondary'} onClick={() => setSearchRepertoire('cover')}>🎵 Cover</button>
            <button type="button" className={searchRepertoire === 'ambos' ? '' : 'secondary'} onClick={() => setSearchRepertoire('ambos')}>✍️🎵 Os dois</button>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} style={{ width: 'auto' }} />
            Só quem está disponível para shows
          </label>
          {artists
            .filter((a) => !onlyAvailable || a.available_for_shows)
            .filter((a) => !searchCity.trim() || (a.city ?? '').toLowerCase().includes(searchCity.trim().toLowerCase()))
            .filter((a) => !searchStyle.trim() || (a.styles ?? '').toLowerCase().includes(searchStyle.trim().toLowerCase()))
            .filter((a) => !searchRepertoire || a.repertoire === searchRepertoire || (searchRepertoire !== 'ambos' && a.repertoire === 'ambos'))
            .map((artist) => (
              <div key={artist.id} className="row" style={{ justifyContent: 'space-between', marginTop: 10, flexWrap: 'wrap' }}>
                <div>
                  <UserChip userId={artist.id} name={artist.display_name} avatarUrl={artist.avatar_url} onViewProfile={onViewProfile} />
                  <div className="muted">
                    {artist.city ? `📍 ${artist.city}` : ''}{artist.styles ? ` · 🎶 ${artist.styles}` : ''}
                    {artist.format ? ` · 🎤 ${artist.format}` : ''}{artist.repertoire ? ` · ${artist.repertoire === 'autoral' ? '✍️ autoral' : artist.repertoire === 'cover' ? '🎵 cover' : '✍️🎵 autoral e cover'}` : ''}
                    {artist.available_for_shows ? ' · 🟢 disponível' : ''}
                  </div>
                </div>
                <button type="button" className="secondary" onClick={() => onViewProfile(artist.id)}>
                  Ver perfil e convidar
                </button>
              </div>
            ))}
          {artists.filter((a) => !onlyAvailable || a.available_for_shows).length === 0 && (
            <p className="muted">Nenhum músico disponível ainda com esse filtro.</p>
          )}
        </div>
      )}

      <ConfirmedShows onViewProfile={onViewProfile} />

      {confirmed.filter((sh) => sh.contractor_id === userId || sh.artist_id === userId).length > 0 && (
        <>
          <h3>⭐ Avaliar shows confirmados</h3>
          {confirmed
            .filter((sh) => sh.contractor_id === userId || sh.artist_id === userId)
            .map((show) => {
              const key = `${show.source}-${show.source_id}`
              const other = show.contractor_id === userId ? show.artist : show.contractor
              const draft = ratingDraft[key] ?? { stars: 0, comment: '' }
              return (
                <div className="card" key={key}>
                  <strong>{show.title}</strong>
                  <div className="muted">{fmtDate(show.show_date)} · com {other?.display_name ?? 'a outra parte'}</div>
                  {myRatings[key] ? (
                    <p>Você avaliou com {'⭐'.repeat(myRatings[key])}</p>
                  ) : (
                    <>
                      <div className="row" style={{ marginTop: 8 }}>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button key={n} type="button" className={draft.stars >= n ? '' : 'secondary'}
                            onClick={() => setRatingDraft({ ...ratingDraft, [key]: { ...draft, stars: n } })}>
                            ⭐ {n}
                          </button>
                        ))}
                      </div>
                      <input value={draft.comment} placeholder="Comentário (opcional)"
                        onChange={(e) => setRatingDraft({ ...ratingDraft, [key]: { ...draft, comment: e.target.value } })} />
                      <button type="button" onClick={() => void rate(show)}>Enviar avaliação</button>
                    </>
                  )}
                </div>
              )
            })}
        </>
      )}

      {(accountType === 'artist' || accountType === 'producer') && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🔎 Buscar contratantes</h3>
          <input value={searchContractorCity} onChange={(e) => setSearchContractorCity(e.target.value)}
            placeholder="Cidade ou bairro (ex.: Rio, Lapa)" />
          {contractors
            .filter((c) => !searchContractorCity.trim()
              || `${c.city ?? ''} ${c.neighborhood ?? ''}`.toLowerCase().includes(searchContractorCity.trim().toLowerCase()))
            .map((contractor) => (
              <div key={contractor.id} className="row" style={{ justifyContent: 'space-between', marginTop: 10, flexWrap: 'wrap' }}>
                <div>
                  <UserChip userId={contractor.id} name={contractor.display_name} avatarUrl={contractor.avatar_url} onViewProfile={onViewProfile} />
                  {contractor.is_verified && <span className="badge ok" style={{ marginLeft: 6 }}>✓ Verificado</span>}
                  <div className="muted">
                    {[contractor.venue_type, contractor.neighborhood, contractor.city].filter(Boolean).join(' · ')}
                    {contractor.styles ? ` · 🎶 procura: ${contractor.styles}` : ''}
                  </div>
                </div>
                <span className="row" style={{ flexWrap: 'wrap' }}>
                  <HouseProducerButton userId={userId} profileId={contractor.id}
                    profileName={contractor.display_name} profileType="contractor" />
                  <button type="button" className="secondary" onClick={() => onViewProfile(contractor.id)}>
                    Ver perfil e contato
                  </button>
                </span>
              </div>
            ))}
          {contractors.length === 0 && <p className="muted">Nenhum contratante cadastrado ainda.</p>}
        </div>
      )}

      {loading && <p className="muted">Carregando chamadas...</p>}

      {accountType === 'artist' && myApps.length > 0 && (
        <>
          <h3>Minhas candidaturas</h3>
          {myApps.map((app) => {
            const call = calls.find((c) => c.id === app.call_id)
            if (!call) return null
            return (
              <div className="card" key={app.id}>
                <strong>{call.title}</strong> <span className="badge ok">{statusLabel[app.status]}</span>
                <div className="muted">
                  {call.contractor?.display_name} · {fmtDate(call.show_date)}{call.show_time ? ` · ${call.show_time}` : ''}
                  {call.fee ? ` · ${call.fee}` : ''}
                </div>
                {app.status === 'pending' && (
                  <button type="button" className="danger" style={{ marginTop: 8 }} onClick={() => void withdraw(app)}>
                    Desistir
                  </button>
                )}
              </div>
            )
          })}
        </>
      )}

      <h3>{accountType === 'contractor' ? 'Minhas chamadas' : 'Chamadas abertas'}</h3>
      {!loading && (accountType === 'contractor' ? myCalls : openCalls).length === 0 && (
        <p className="muted">
          {accountType === 'contractor'
            ? 'Você ainda não postou nenhuma chamada. Crie a primeira acima!'
            : 'Nenhuma chamada aberta no momento. Volte logo — os contratantes estão chegando!'}
        </p>
      )}
      {(accountType === 'contractor' ? myCalls : openCalls).map((call) => {
        const callApps = applications.filter((a) => a.call_id === call.id)
        const mine = myApps.find((a) => a.call_id === call.id)
        return (
          <article className="card" key={call.id}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <UserChip userId={call.contractor_id} name={call.contractor?.display_name ?? 'Contratante'}
                avatarUrl={call.contractor?.avatar_url} onViewProfile={onViewProfile} />
              <span className="badge ok">{call.status === 'open' ? '🟢 Aberta' : '⚪ Encerrada'}</span>
            </div>
            <h3 style={{ margin: '10px 0 4px' }}>{call.title}</h3>
            <p className="muted" style={{ margin: 0 }}>
              📅 {fmtDate(call.show_date)}{call.show_time ? ` · ${call.show_time}` : ''}
              {(call.neighborhood || call.city) && <> · 📍 {[call.neighborhood, call.city].filter(Boolean).join(', ')}</>}
              {call.fee && <> · 💰 {call.fee}</>}
              {call.format && <> · 🎤 {call.format}</>}
              {call.styles && <> · 🎶 {call.styles}</>}
            </p>
            {call.description && <p style={{ whiteSpace: 'pre-wrap' }}>{call.description}</p>}

            {accountType === 'artist' && !mine && call.status === 'open' && (
              <div style={{ marginTop: 10 }}>
                <input
                  value={applyMessage[call.id] ?? ''}
                  onChange={(e) => setApplyMessage({ ...applyMessage, [call.id]: e.target.value })}
                  placeholder="Mensagem para o contratante (opcional)"
                />
                <button type="button" disabled={busy === call.id} onClick={() => void apply(call)}>
                  {busy === call.id ? 'Enviando...' : '🙋 Quero tocar! Candidatar-me'}
                </button>
              </div>
            )}
            {accountType === 'artist' && mine && (
              <p><span className="badge ok">{statusLabel[mine.status]}</span></p>
            )}

            {accountType === 'contractor' && call.contractor_id === userId && (
              <>
                <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="secondary" onClick={() => void toggleCall(call)}>
                    {call.status === 'open' ? 'Encerrar chamada' : 'Reabrir chamada'}
                  </button>
                  <button type="button" className="danger" onClick={() => void deleteCall(call)}>Excluir</button>
                </div>
                <h4>Candidaturas ({callApps.length})</h4>
                {callApps.length === 0 && <p className="muted">Ninguém se candidatou ainda.</p>}
                {callApps.map((app) => (
                  <div key={app.id} className="card" style={{ marginTop: 8 }}>
                    <UserChip userId={app.artist_id} name={app.artist?.display_name ?? 'Músico'}
                      avatarUrl={app.artist?.avatar_url} onViewProfile={onViewProfile} />
                    {app.artist?.city && <span className="muted"> · 📍 {app.artist.city}</span>}
                    <span className="badge ok" style={{ marginLeft: 8 }}>{statusLabel[app.status]}</span>
                    {app.message && <p style={{ whiteSpace: 'pre-wrap' }}>“{app.message}”</p>}
                    <div className="row" style={{ flexWrap: 'wrap' }}>
                      <button type="button" className="secondary" onClick={() => onViewProfile(app.artist_id)}>
                        🎧 Ouvir o álbum dele
                      </button>
                      {app.status === 'pending' && (
                        <>
                          <button type="button" disabled={busy === app.id} onClick={() => void decide(app, 'accepted')}>✅ Aceitar</button>
                          <button type="button" className="danger" disabled={busy === app.id} onClick={() => void decide(app, 'rejected')}>Recusar</button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}
