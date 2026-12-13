import { resolveImageUrl } from '../lib/supabase'

/**
 * Foto redondinha + nome da pessoa. Clicando, vai direto para o
 * perfil dela — em qualquer lugar do site onde aparecem.
 */
export default function UserChip({
  userId,
  name,
  avatarUrl,
  subtitle,
  avatarBucket = 'avatars',
  onViewProfile,
}: {
  userId: string | null | undefined
  name: string
  avatarUrl: string | null | undefined
  subtitle?: string
  avatarBucket?: 'avatars' | 'album-tracks'
  onViewProfile?: (id: string) => void
}) {
  const clickable = Boolean(userId && onViewProfile)
  const content = (
    <>
      {avatarUrl ? (
        <img className="avatar-sm" src={resolveImageUrl(avatarBucket, avatarUrl) ?? ''} alt={name} />
      ) : (
        <span className="avatar-sm demo-avatar-fallback">{name.slice(0, 1).toUpperCase() || '?'}</span>
      )}
      <span style={{ textAlign: 'left' }}>
        <strong>{name}</strong>
        {subtitle && <span className="muted" style={{ display: 'block' }}>{subtitle}</span>}
      </span>
    </>
  )
  if (!clickable) return <span className="row" style={{ gap: 10 }}>{content}</span>
  return (
    <button
      type="button"
      className="row"
      style={{ gap: 10, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
      title={`Ver perfil de ${name}`}
      onClick={(e) => { e.stopPropagation(); onViewProfile!(userId!) }}
    >
      {content}
    </button>
  )
}
