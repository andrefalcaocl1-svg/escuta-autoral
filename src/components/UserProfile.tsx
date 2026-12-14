import { useEffect, useState } from 'react'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { formatSupabaseError } from '../lib/errors'
import { PROFILE_PUBLIC_COLUMNS, sortTracks, type DiscoverGallery, type Gallery, type Photo, type Profile } from '../lib/types'
import AlbumPlayer from './AlbumPlayer'
import AlbumLikeButton from './AlbumLikeButton'
import ShareAlbumButton from './ShareAlbumButton'
import { AlbumCoverImage } from './AlbumCover'
import YoutubeVideos from './YoutubeVideos'
import ProfilePhotos from './ProfilePhotos'
import ConfirmedShows from './ConfirmedShows'
import ReportButton from './ReportButton'
import {
  blockUser,
  loadRelation,
  removeFriendship,
  respondFriendRequest,
  sendFriendRequest,
  unblockUser,
  type Relation,
} from '../lib/friends'

/**
 * Página do perfil de OUTRA pessoa (não o "Meu perfil" editável).
 * Mostra foto, nome e descrição dela e os álbuns dela — todos públicos,
 * para ouvir e curtir direto daqui.
 */
export default function UserProfile({
  userId,
  profileId,
  onBack,
  onOpenChat,
}: {
  userId: string
  profileId: string
  onBack: () => void
  onOpenChat?: (profileId: string) => void
}) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [items, setItems] = useState<DiscoverGallery[]>([])
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [openGallery, setOpenGallery] = useState<Gallery | null>(null)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [relation, setRelation] = useState<Relation>({ friendship: null, blockedByMe: false })
  const [busy, setBusy] = useState(false)
  const [viewerType, setViewerType] = useState<'artist' | 'contractor' | 'producer'>('artist')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invite, setInvite] = useState({ show_date: '', show_time: '', fee: '', message: '' })
  const [rating, setRating] = useState<{ avg: number; count: number } | null>(null)

  const isOwn = profileId === userId

  // Casa convida produtor/empresário para a equipe (participar do perfil da casa).
  async function inviteProducerToHouse() {
    if (!supabase || !profile) return
    setError(''); setInfo('')
    const { data: me } = await supabase.from('profiles').select('display_name, city').eq('id', userId).single()
    let { data: team } = await supabase.from('projects').select('id, name')
      .eq('owner_id', userId).eq('kind', 'venue').limit(1).maybeSingle()
    if (!team) {
      const { data: created, error } = await supabase.from('projects').insert({
        owner_id: userId, kind: 'venue',
        name: (me as { display_name?: string })?.display_name || 'Minha casa',
        description: 'Equipe da casa', city: (me as { city?: string })?.city || '',
      }).select('id, name').single()
      if (error) { setError(error.message); return }
      team = created
    }
    const { error } = await supabase.from('project_members').insert({
      project_id: (team as { id: string }).id, user_id: profile.id,
      role: 'member', status: 'pending', source: 'invite',
    })
    if (error) setError(error.message.includes('duplicate') ? 'Esse produtor/empresário já foi convidado ou já faz parte da equipe.' : error.message)
    else setInfo(`Solicitação enviada para ${profile.display_name}! Aceitando, ele passa a participar do perfil da casa, igual a uma banda: postar, administrar e conversar no chat da equipe.`)
  }

  // Produtor/empresário pede para produzir os eventos da casa e participar do perfil dela.
  async function requestProduceHouse() {
    if (!supabase || !profile) return
    setError(''); setInfo('')
    const { data: team } = await supabase.from('projects').select('id, name')
      .eq('owner_id', profile.id).eq('kind', 'venue').limit(1).maybeSingle()
    if (!team) {
      setError('Esta casa ainda não criou a equipe dela. Fale com ela pelo contato do perfil e peça para criar em 🎸 Projetos → equipe da casa.')
      return
    }
    const { error } = await supabase.from('project_members').insert({
      project_id: (team as { id: string }).id, user_id: userId,
      role: 'member', status: 'pending', source: 'request',
    })
    if (error) setError(error.message.includes('duplicate') ? 'Você já pediu ou já faz parte da equipe desta casa.' : error.message)
    else setInfo(`Solicitação enviada para ${profile.display_name}! A casa vai ser avisada e, aceitando, você passa a participar do perfil dela, igual a uma banda.`)
  }

  async function load() {
    if (!supabase) return
    const { data: prof } = await supabase.from('profiles').select(PROFILE_PUBLIC_COLUMNS).eq('id', profileId).single()
    if (prof) setProfile(prof as Profile)
    const { data: me } = await supabase.from('profiles').select('account_type').eq('id', userId).single()
    if (me) setViewerType(((me as { account_type?: string }).account_type as 'artist' | 'contractor' | 'producer') ?? 'artist')
    const { data, error: rpcError } = await supabase.rpc('discover_galleries')
    if (rpcError) setError(rpcError.message)
    setItems(((data as DiscoverGallery[]) ?? []).filter((g) => g.owner_id === profileId))
    if (!isOwn) setRelation(await loadRelation(userId, profileId))
    const { data: ratingRows } = await supabase.from('show_ratings').select('stars').eq('reviewed_id', profileId)
    const stars = ((ratingRows as { stars: number }[]) ?? []).map((r) => r.stars)
    setRating(stars.length ? { avg: stars.reduce((a, b) => a + b, 0) / stars.length, count: stars.length } : null)
  }
  useEffect(() => { void load() }, [profileId])

  async function openAlbum(item: DiscoverGallery) {
    if (!supabase) return
    const { data: g } = await supabase.from('galleries').select('*').eq('id', item.gallery_id).single()
    if (!g) { setError('Não consegui abrir este álbum.'); return }
    setOpenGallery(g as Gallery)
    const { data } = await supabase.from('photos').select('*').eq('gallery_id', item.gallery_id).order('created_at', { ascending: true })
    setPhotos(sortTracks((data as Photo[]) ?? []))
  }

  async function act(fn: () => Promise<void>, okMessage: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setInfo('')
    try {
      await fn()
      setInfo(okMessage)
      await load()
    } catch (err) {
      setError(formatSupabaseError(err, 'Não foi possível concluir. Tente de novo.'))
    } finally {
      setBusy(false)
    }
  }

  function confirmBlock() {
    const name = profile?.display_name || 'esta pessoa'
    const ok = window.confirm(
      `Bloquear ${name}?\n\n` +
        'Vocês deixam de ser amigos, o chat entre vocês para de funcionar, ' +
        'ela não poderá te mandar pedidos de amizade e vocês não verão ' +
        'os álbuns um do outro. Dá para desbloquear depois.',
    )
    if (!ok) return
    void act(() => blockUser(userId, profileId), `${name} foi bloqueado(a).`)
  }

  const friendship = relation.friendship
  const isFriend = friendship?.status === 'accepted' && !relation.blockedByMe

  if (openGallery) {
    return (
      <div>
        <button className="secondary" onClick={() => setOpenGallery(null)}>← Voltar ao perfil</button>
        <h2>{openGallery.title}</h2>
        <p className="muted">{openGallery.description}</p>
        <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
          <AlbumLikeButton albumId={openGallery.id} userId={userId} />
          <ShareAlbumButton albumId={openGallery.id} albumTitle={openGallery.title} userId={userId} projectId={openGallery.project_id} />
          <ReportButton galleryId={openGallery.id} galleryTitle={openGallery.title} ownerId={openGallery.owner_id} userId={userId} />
        </div>
        <AlbumPlayer tracks={photos} userId={userId} albumId={openGallery.id} albumTitle={openGallery.title} ownerId={openGallery.owner_id} coverPath={openGallery.cover_path} />
      </div>
    )
  }

  return (
    <div>
      <button className="secondary" onClick={onBack}>← Voltar</button>
      {error && <div className="error">{error}</div>}
      {info && <div className="notice">{info}</div>}
      {!profile ? (
        <p className="muted">Carregando perfil...</p>
      ) : (
        <>
          <div className="card">
            <div className="row">
              {profile.avatar_url ? (
                <img
                  className="avatar"
                  src={resolveImageUrl('avatars', profile.avatar_url) ?? ''}
                  alt={profile.display_name}
                  title="Ver foto grande"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setAvatarOpen(true)}
                />
              ) : (
                <div className="avatar" />
              )}
              <div>
                <h2 style={{ margin: 0 }}>{profile.display_name || 'Usuário'}</h2>
                <p style={{ margin: '4px 0 0' }}>
                  <span className="badge ok">
                    {profile.account_type === 'contractor' ? '🎧 Contratante' : profile.account_type === 'producer' ? '🎛️ Produtor/empresário' : '🎤 Artista'}{profile.is_verified ? ' ✓ Verificado' : ''}
                  </span>
                  {profile.venue_type && <span className="muted"> {profile.venue_type}</span>}
                </p>
                {(profile.city || profile.neighborhood) && (
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    📍 {[profile.neighborhood, profile.city].filter(Boolean).join(', ')}
                  </p>
                )}
                {profile.capacity ? <p className="muted" style={{ margin: '4px 0 0' }}>👥 Capacidade: {profile.capacity} pessoas</p> : null}
                {profile.styles && <p className="muted" style={{ margin: '4px 0 0' }}>🎶 {profile.account_type === 'contractor' ? 'Procura' : 'Toca'}: {profile.styles}</p>}
                {profile.instrument && <p className="muted" style={{ margin: '4px 0 0' }}>🎸 Toca: {profile.instrument}</p>}
                {profile.format && <p className="muted" style={{ margin: '4px 0 0' }}>🎤 Formato: {profile.format}</p>}
                {profile.repertoire && (
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    {profile.repertoire === 'autoral' ? '✍️ Repertório autoral' : profile.repertoire === 'cover' ? '🎵 Repertório cover' : '✍️🎵 Autoral e cover'}
                  </p>
                )}
                {profile.available_for_shows && <p style={{ margin: '4px 0 0' }}><span className="badge ok">🟢 Disponível para shows</span></p>}
                {rating && <p className="muted" style={{ margin: '4px 0 0' }}>⭐ {rating.avg.toFixed(1)} ({rating.count} {rating.count === 1 ? 'avaliação' : 'avaliações'})</p>}
                {(profile.whatsapp || profile.instagram || profile.contact_email) && (
                  <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                    {profile.whatsapp && (
                      <a href={`https://wa.me/${profile.whatsapp.replace(/\D/g, '').replace(/^(?!55)/, '55')}`} target="_blank" rel="noopener noreferrer">
                        <button type="button">💬 WhatsApp</button>
                      </a>
                    )}
                    {profile.instagram && (
                      <a href={`https://instagram.com/${profile.instagram.replace(/^@/, '')}`} target="_blank" rel="noopener noreferrer">
                        <button type="button" className="secondary">📷 Instagram</button>
                      </a>
                    )}
                    {profile.contact_email && (
                      <a href={`mailto:${profile.contact_email}`}>
                        <button type="button" className="secondary">✉️ E-mail</button>
                      </a>
                    )}
                  </div>
                )}
                {profile.bio && <p className="muted" style={{ margin: '4px 0 0' }}>{profile.bio}</p>}
                {!isOwn && viewerType === 'contractor' && profile.account_type === 'producer' && (
                  <div style={{ marginTop: 12 }}>
                    <button type="button" onClick={() => void inviteProducerToHouse()}>
                      🎛️ Convidar para produzir os eventos da casa
                    </button>
                    <p className="muted">Aceitando, ele participa do perfil da casa junto com você, igual à participação numa banda.</p>
                  </div>
                )}
                {!isOwn && viewerType === 'producer' && profile.account_type === 'contractor' && (
                  <div style={{ marginTop: 12 }}>
                    <button type="button" onClick={() => void requestProduceHouse()}>
                      🎛️ Quero produzir os eventos desta casa
                    </button>
                    <p className="muted">A casa recebe sua solicitação e, aceitando, você participa do perfil dela junto com a equipe, igual à participação numa banda.</p>
                  </div>
                )}
                {!isOwn && viewerType === 'contractor' && profile.account_type === 'artist' && (
                  <div style={{ marginTop: 12 }}>
                    {!inviteOpen ? (
                      <button type="button" onClick={() => setInviteOpen(true)}>📣 Convidar para um show</button>
                    ) : (
                      <form onSubmit={(e) => { e.preventDefault(); void (async () => {
                        if (!supabase) return
                        const { error } = await supabase.from('show_invites').insert({
                          contractor_id: userId, artist_id: profile.id,
                          show_date: invite.show_date, show_time: invite.show_time,
                          fee: invite.fee.trim(), message: invite.message.trim(),
                        })
                        if (error) setError(error.message)
                        else { setInfo(`Convite enviado para ${profile.display_name}! Ele vai ser avisado nas notificações.`); setInviteOpen(false) }
                      })() }}>
                        <label>Data do show</label>
                        <input type="date" required value={invite.show_date} onChange={(e) => setInvite({ ...invite, show_date: e.target.value })} />
                        <label>Horário</label>
                        <input value={invite.show_time} onChange={(e) => setInvite({ ...invite, show_time: e.target.value })} placeholder="Ex.: 20h às 23h" />
                        <label>Cachê</label>
                        <input value={invite.fee} onChange={(e) => setInvite({ ...invite, fee: e.target.value })} placeholder="Ex.: R$ 800 + consumação" />
                        <label>Mensagem</label>
                        <textarea rows={3} value={invite.message} onChange={(e) => setInvite({ ...invite, message: e.target.value })} placeholder="Conte do show, do espaço, passagem de som..." />
                        <div className="row">
                          <button type="submit">Enviar convite</button>
                          <button type="button" className="secondary" onClick={() => setInviteOpen(false)}>Cancelar</button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
            {!isOwn && (
              <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                {relation.blockedByMe ? (
                  <>
                    <span className="badge bad">🚫 Bloqueado por você</span>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => void act(() => unblockUser(userId, profile.id), 'Desbloqueado. Para conversar de novo, é preciso um novo pedido de amizade aceito.')}
                    >
                      Desbloquear
                    </button>
                  </>
                ) : isFriend ? (
                  <>
                    <span className="badge ok">Amigos</span>
                    {onOpenChat && <button onClick={() => onOpenChat(profile.id)}>Conversar</button>}
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Desfazer a amizade com ${profile.display_name || 'esta pessoa'}? O chat entre vocês para de funcionar.`)) {
                          void act(() => removeFriendship(friendship!.id), 'Amizade desfeita.')
                        }
                      }}
                    >
                      Desfazer amizade
                    </button>
                  </>
                ) : friendship?.status === 'pending' && friendship.requester_id === userId ? (
                  <>
                    <span className="badge warn">⏳ Pedido de amizade enviado</span>
                    <button className="secondary" disabled={busy} onClick={() => void act(() => removeFriendship(friendship.id), 'Pedido cancelado.')}>
                      Cancelar pedido
                    </button>
                  </>
                ) : friendship?.status === 'pending' ? (
                  <>
                    <span className="badge warn">Quer ser seu amigo</span>
                    <button disabled={busy} onClick={() => void act(() => respondFriendRequest(friendship.id, true), 'Amizade aceita! Já podem conversar no chat.')}>
                      Aceitar amizade
                    </button>
                    <button className="secondary" disabled={busy} onClick={() => void act(() => respondFriendRequest(friendship.id, false), 'Pedido recusado.')}>
                      Recusar
                    </button>
                  </>
                ) : (
                  <button
                    disabled={busy}
                    onClick={() => void act(() => sendFriendRequest(userId, profile.id), `Pedido de amizade enviado para ${profile.display_name || 'Usuário'}. O chat libera quando ela aceitar.`)}
                  >
                    Adicionar amigo
                  </button>
                )}
                {!relation.blockedByMe && (
                  <button className="danger" disabled={busy} onClick={confirmBlock}>
                    Bloquear
                  </button>
                )}
              </div>
            )}
            {!isOwn && !isFriend && !relation.blockedByMe && (
              <p className="muted" style={{ marginTop: 8 }}>
                O chat só funciona entre amigos — envie um pedido de amizade para conversar.
              </p>
            )}
          </div>

          {isOwn ? (
            <p className="muted">Este é o seu perfil. Para gerenciar seus álbuns, use a aba Meus Álbuns.</p>
          ) : relation.blockedByMe ? (
            <p className="muted">
              Você bloqueou esta pessoa: sem chat, sem pedidos de amizade e sem
              ver os álbuns um do outro. Para desfazer, toque em Desbloquear acima.
            </p>
          ) : (
            <>
              <ConfirmedShows profileId={profile.id} onViewProfile={() => undefined} title="🎉 Shows confirmados" />
              <ProfilePhotos profileId={profile.id} ownerName={profile.display_name || 'Usuário'} />
              <YoutubeVideos profileId={profile.id} ownerName={profile.display_name || 'Usuário'} />
              {profile.account_type !== 'contractor' && (
                <>
              <h2>Álbuns de {profile.display_name || 'Usuário'}</h2>
              <p className="muted">Os álbuns são públicos: ouça o álbum inteiro e curta os que você gostar.</p>
              {items.length === 0 ? (
                <p className="muted">Esta pessoa ainda não tem álbuns.</p>
              ) : (
                items.map((item) => (
                  <div key={item.gallery_id} className="card">
                    <div className="row" style={{ alignItems: 'center', gap: 12 }}>
                      <AlbumCoverImage coverPath={item.cover_path} title={item.title} size={64} />
                      <strong>{item.title}</strong>{item.release_year ? <span className="muted"> ({item.release_year})</span> : ''}
                    </div> <span className="badge ok">🌐 Público</span>
                    {item.description && <p className="muted">{item.description}</p>}
                    <div className="row" style={{ flexWrap: 'wrap', marginTop: 10 }}>
                      <button onClick={() => void openAlbum(item)}>🎧 Ouvir álbum</button>
                      <AlbumLikeButton albumId={item.gallery_id} userId={userId} />
                      <ShareAlbumButton albumId={item.gallery_id} albumTitle={item.title} userId={userId} />
                      <ReportButton galleryId={item.gallery_id} galleryTitle={item.title} ownerId={item.owner_id} userId={userId} />
                    </div>
                  </div>
                ))
              )}
                </>
              )}
            </>
          )}
        </>
      )}
      {avatarOpen && profile?.avatar_url && (
        <div className="lightbox" onClick={() => setAvatarOpen(false)}>
          <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <img src={resolveImageUrl('avatars', profile.avatar_url) ?? ''} alt={profile.display_name} />
            <p className="muted">{profile.display_name}</p>
            <button onClick={() => setAvatarOpen(false)}>Fechar ✕</button>
          </div>
        </div>
      )}
    </div>
  )
}
