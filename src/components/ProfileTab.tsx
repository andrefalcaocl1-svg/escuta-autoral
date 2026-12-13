import { useState } from 'react'
import { fileExt, resolveImageUrl, supabase } from '../lib/supabase'
import { PROFILE_PUBLIC_COLUMNS, type Profile } from '../lib/types'
import YoutubeVideos from './YoutubeVideos'
import ProfilePhotos from './ProfilePhotos'

export default function ProfileTab({ profile, onSaved }: { profile: Profile; onSaved: (p: Profile) => void }) {
  const [name, setName] = useState(profile.display_name)
  const [bio, setBio] = useState(profile.bio)
  const [city, setCity] = useState(profile.city ?? '')
  const [accountType, setAccountType] = useState<'artist' | 'contractor' | 'producer'>(profile.account_type ?? 'artist')
  const [venueType, setVenueType] = useState(profile.venue_type ?? '')
  const [neighborhood, setNeighborhood] = useState(profile.neighborhood ?? '')
  const [capacity, setCapacity] = useState(profile.capacity ? String(profile.capacity) : '')
  const [styles, setStyles] = useState(profile.styles ?? '')
  const [instrument, setInstrument] = useState(profile.instrument ?? '')
  const [whatsapp, setWhatsapp] = useState(profile.whatsapp ?? '')
  const [instagram, setInstagram] = useState(profile.instagram ?? '')
  const [contactEmail, setContactEmail] = useState(profile.contact_email ?? '')
  const [available, setAvailable] = useState(Boolean(profile.available_for_shows))
  const [format, setFormat] = useState(profile.format ?? '')
  const [repertoire, setRepertoire] = useState(profile.repertoire ?? '')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setInfo('')
    setSaving(true)
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const { data, error } = await supabase
        .from('profiles')
        .update({
          display_name: name.trim(),
          bio: bio.trim(),
          city: city.trim(),
          account_type: accountType,
          venue_type: venueType.trim(),
          neighborhood: neighborhood.trim(),
          capacity: capacity ? Number(capacity) : null,
          styles: styles.trim(),
          instrument: instrument.trim(),
          whatsapp: whatsapp.trim(),
          instagram: instagram.trim().replace(/^@/, ''),
          contact_email: contactEmail.trim(),
          available_for_shows: available,
          format: format.trim(),
          repertoire,
          updated_at: new Date().toISOString(),
        })
        .eq('id', profile.id)
        .select(PROFILE_PUBLIC_COLUMNS)
        .single()
      if (error) throw error
      onSaved(data as Profile)
      setInfo('Perfil atualizado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar.')
    } finally {
      setSaving(false)
    }
  }

  async function uploadAvatar(file: File) {
    setError('')
    setUploading(true)
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const path = `${profile.id}/avatar-${Date.now()}.${fileExt(file.name)}`
      const { error: upErr } = await supabase.storage.from('avatars').upload(path, file, { upsert: true })
      if (upErr) throw upErr
      const { data, error } = await supabase
        .from('profiles')
        .update({ avatar_url: path, updated_at: new Date().toISOString() })
        .eq('id', profile.id)
        .select(PROFILE_PUBLIC_COLUMNS)
        .single()
      if (error) throw error
      onSaved(data as Profile)
      setInfo('Foto de perfil atualizada.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar a foto.')
    } finally {
      setUploading(false)
    }
  }

  async function removeAvatar() {
    setError('')
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      if (profile.avatar_url) await supabase.storage.from('avatars').remove([profile.avatar_url])
      const { data, error } = await supabase
        .from('profiles')
        .update({ avatar_url: null, updated_at: new Date().toISOString() })
        .eq('id', profile.id)
        .select(PROFILE_PUBLIC_COLUMNS)
        .single()
      if (error) throw error
      onSaved(data as Profile)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover a foto.')
    }
  }

  const avatarSrc = resolveImageUrl('avatars', profile.avatar_url)

  return (
    <>
    <div className="card">
      <h2>Meu perfil {accountType === 'contractor' ? '🎧 Contratante' : accountType === 'producer' ? '🎛️ Produtor/empresário' : '🎤 Artista'}</h2>
      <p className="muted">Sua foto, seu nome artístico e sua descrição aparecem para os outros músicos e ouvintes da rede.</p>
      {error && <div className="error">{error}</div>}
      {info && <div className="notice">{info}</div>}
      <div className="row">
        {avatarSrc ? <img className="avatar" src={avatarSrc} alt="Foto de perfil" /> : <div className="avatar" />}
        <div>
          <label>Foto de perfil</label>
          <input
            type="file"
            accept="image/*"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void uploadAvatar(f)
            }}
          />
          {profile.avatar_url && (
            <button className="secondary" onClick={() => void removeAvatar()}>Remover foto</button>
          )}
        </div>
      </div>
      <form onSubmit={save}>
        <label>Tipo de conta</label>
        <div className="row">
          <button type="button" className={accountType === 'artist' ? '' : 'secondary'} onClick={() => setAccountType('artist')}>🎤 Artista / músico</button>
          <button type="button" className={accountType === 'contractor' ? '' : 'secondary'} onClick={() => setAccountType('contractor')}>🎧 Contratante / casa de show</button>
          <button type="button" className={accountType === 'producer' ? '' : 'secondary'} onClick={() => setAccountType('producer')}>🎛️ Produtor/empresário</button>
        </div>
        <label>{accountType === 'contractor' ? 'Nome da casa ou evento' : 'Nome ou nome artístico'}</label>
        <input value={name} onChange={(e) => setName(e.target.value)} required />
        <label>Descrição</label>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="Ex.: MPB autoral do Rio — voz, violão e canções próprias. Shows e parcerias por DM." />
        <label>Cidade</label>
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ex.: Rio de Janeiro, RJ" />
        {accountType === 'contractor' && (
          <>
            <label>Tipo de espaço</label>
            <input value={venueType} onChange={(e) => setVenueType(e.target.value)} placeholder="Ex.: casa de show, bar, produtor/empresárioa, festival" />
            <label>Bairro</label>
            <input value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} placeholder="Ex.: Botafogo" />
            <label>Capacidade (pessoas)</label>
            <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Ex.: 200" />
            <label>Estilos que você procura</label>
            <input value={styles} onChange={(e) => setStyles(e.target.value)} placeholder="Ex.: MPB, samba, rock autoral" />
          </>
        )}
        {accountType === 'artist' && (
          <>
            <label>O que você toca</label>
            <input value={instrument} onChange={(e) => setInstrument(e.target.value)} placeholder="Ex.: voz e violão, bateria, baixo, guitarra, teclado" />
            <label>Estilos que você toca</label>
            <input value={styles} onChange={(e) => setStyles(e.target.value)} placeholder="Ex.: MPB autoral, samba" />
            <label>Repertório</label>
            <div className="row">
              <button type="button" className={repertoire === 'autoral' ? '' : 'secondary'} onClick={() => setRepertoire('autoral')}>✍️ Autoral</button>
              <button type="button" className={repertoire === 'cover' ? '' : 'secondary'} onClick={() => setRepertoire('cover')}>🎵 Cover</button>
              <button type="button" className={repertoire === 'ambos' ? '' : 'secondary'} onClick={() => setRepertoire('ambos')}>✍️🎵 Os dois</button>
            </div>
            <label>Formato</label>
            <input value={format} onChange={(e) => setFormat(e.target.value)} placeholder="Ex.: solo voz e violão, duo, banda" />
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} style={{ width: 'auto' }} />
              Disponível para shows (apareço na busca dos contratantes)
            </label>
          </>
        )}
        {accountType === 'producer' && (
          <>
            <label>Estilos com que você trabalha</label>
            <input value={styles} onChange={(e) => setStyles(e.target.value)} placeholder="Ex.: MPB autoral, rock, samba" />
            <p className="muted">Como produtor/empresário, você participa de projetos de banda e de equipes de casa na aba Projetos — peça para entrar ou aceite um convite.</p>
          </>
        )}
        <label>WhatsApp para contato</label>
        <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Ex.: 21 99999-9999" />
        <label>Instagram</label>
        <input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="Ex.: @suacasa" />
        <label>E-mail para contato</label>
        <input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="Ex.: shows@suacasa.com.br" />
        <button type="submit" disabled={saving}>{saving ? 'Salvando...' : 'Salvar perfil'}</button>
      </form>
    </div>
    <ProfilePhotos profileId={profile.id} canEdit />
    <YoutubeVideos profileId={profile.id} canEdit />
    </>
  )
}
