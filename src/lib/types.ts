export interface Profile {
  id: string
  /**
   * O e-mail NÃO faz parte do perfil público: ele existe só no banco
   * (para o login) e nunca é devolvido nem exibido pelo app — nem o
   * seu, nem o de mais ninguém. Usuários são identificados só por
   * nome, foto e descrição.
   */
  display_name: string
  /**
   * Nome de usuário INTERNO do perfil de demonstração (ex.: marina-souza).
   * Só o administrador vê, na página "Perfis demo", para entrar no perfil
   * sem e-mail e senha. Nunca aparece no perfil público nem nas consultas
   * dos outros usuários — para eles, é um perfil normal, sem selo.
   */
  username?: string | null
  bio: string
  /** Cidade do artista (ex.: Rio de Janeiro, RJ). */
  city?: string
  /** 'artist' = músico; 'contractor' = contratante/produtor/empresário/casa de show. */
  account_type?: 'artist' | 'contractor' | 'producer'
  venue_type?: string
  neighborhood?: string
  capacity?: number | null
  styles?: string
  /** O que o artista toca (ex.: voz e violão, bateria). */
  instrument?: string
  is_band?: boolean
  whatsapp?: string
  instagram?: string
  contact_email?: string
  available_for_shows?: boolean
  format?: string
  /** 'autoral' | 'cover' | 'ambos' */
  repertoire?: string
  is_verified?: boolean
  avatar_url: string | null
  /**
   * true = perfil de demonstração. Marca só interna do banco: não é
   * pedida nas consultas públicas nem mostrada na interface. Só a Edge
   * Function de perfis demo (depois de confirmar o administrador) e as
   * funções SQL de automação enxergam essa marca.
   */
  is_demo?: boolean
  /**
   * Administrador da moderação (ver README e supabase/schema.sql).
   * O primeiro usuário real cadastrado vira admin automaticamente.
   * Os álbuns são públicos para todos; a moderação só revisa álbuns
   * denunciados, e cada revisão fica registrada no log de moderação.
   */
  is_admin?: boolean
  created_at: string
}

/**
 * Colunas públicas de um perfil — as únicas que o app pede ao banco.
 * O e-mail fica fora de propósito: nenhuma consulta de perfil o inclui,
 * nem mesmo a do próprio usuário logado. A marca de demonstração
 * (is_demo) e o nome de usuário interno dos demos (username) também
 * ficam fora: para os outros usuários, um perfil demo é um perfil
 * normal, sem selo nem qualquer aviso.
 */
export const PROFILE_PUBLIC_COLUMNS =
  'id, display_name, bio, city, account_type, venue_type, neighborhood, capacity, styles, instrument, is_band, whatsapp, instagram, contact_email, available_for_shows, format, repertoire, is_verified, avatar_url, created_at'

export interface Gallery {
  id: string
  owner_id: string
  title: string
  description: string
  is_private: boolean
  /** Caminho da imagem da capa no Storage (null = sem capa). */
  cover_path?: string | null
  /** Ano do álbum (ex.: 2026), preenchido pelo dono. */
  release_year?: number | null
  /** null = álbum pessoal; com valor = álbum dentro de uma comunidade. */
  community_id: string | null
  /** null = álbum pessoal; com valor = álbum de um projeto coletivo. */
  project_id?: string | null
  created_at: string
}

/** Uma comunidade: nome e tema livres, criados por quem a criou. */
export interface Community {
  id: string
  creator_id: string
  name: string
  theme: string
  description: string
  created_at: string
  creator_name?: string
  creator_avatar_url?: string | null
  member_count?: number
  gallery_count?: number
  is_member?: boolean
}

export interface Photo {
  id: string
  gallery_id: string
  owner_id: string
  storage_path: string
  caption: string
  /** 'photo' ou 'video' — vídeos são MP4 ou WebM, até 50 MB. */
  media_type: 'audio' | 'photo' | 'video'
  /** Duração do vídeo em segundos (só para vídeos). */
  duration_seconds: number | null
  /** Posição da faixa no álbum (null = ainda sem ordem definida). */
  track_order?: number | null
  created_at: string
}

/** Ordena as faixas do álbum: ordem definida pelo dono, depois envio. */
export function sortTracks(tracks: Photo[]): Photo[] {
  return [...tracks].sort((a, b) => {
    const ao = a.track_order ?? Number.MAX_SAFE_INTEGER
    const bo = b.track_order ?? Number.MAX_SAFE_INTEGER
    if (ao !== bo) return ao - bo
    return a.created_at.localeCompare(b.created_at)
  })
}

/** Limite de tamanho por vídeo: 50 MB. */
export const VIDEO_MAX_BYTES = 50 * 1024 * 1024
export const VIDEO_MAX_MB = 50
/** Formatos de vídeo aceitos no upload. */
export const VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const

/** Emojis disponíveis para reagir a uma foto. */
/** Curtida das músicas do álbum: só o coração. */
export const REACTION_EMOJIS = ['❤️'] as const
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number]

/** Uma reação com emoji numa foto: no máximo uma por usuário por foto. */
export interface PhotoReaction {
  id: string
  photo_id: string
  user_id: string
  emoji: ReactionEmoji
  created_at: string
}

export interface DiscoverGallery {
  gallery_id: string
  title: string
  description: string
  owner_id: string
  owner_name: string
  owner_avatar_url: string | null
  owner_bio: string
  created_at: string
  /** null = álbum pessoal; com valor = álbum dentro de uma comunidade. */
  community_id: string | null
  community_name: string | null
  cover_path?: string | null
  release_year?: number | null
}

export interface Share {
  id: string
  gallery_id: string
  owner_id: string
  token: string
  password_hash: string | null
  expires_at: string | null
  created_at: string
}

/** Uma mensagem de texto do chat direto entre dois usuários. */
export interface Message {
  id: string
  sender_id: string
  receiver_id: string
  body: string
  is_read: boolean
  created_at: string
  sender?: Profile
  receiver?: Profile
}

export interface SharedPhotoRow {
  gallery_id: string
  title: string
  description: string
  owner_name: string
  storage_path: string | null
  caption: string | null
  media_type: 'audio' | 'photo' | 'video' | null
  duration_seconds: number | null
  photo_created_at: string | null
  cover_path?: string | null
}

/** Motivos de denúncia de uma galeria (ou de uma foto/vídeo dela). */
export const REPORT_REASONS = ['direitos autorais', 'conteúdo impróprio', 'spam', 'outro'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

/** Status de uma denúncia: open | dismissed | removed_gallery | removed_photo */
export type ReportStatus = 'open' | 'dismissed' | 'removed_gallery' | 'removed_photo'

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  open: 'Aberta',
  dismissed: 'Arquivada — álbum mantido',
  removed_gallery: 'Resolvida — álbum removido',
  removed_photo: 'Resolvida — música removida',
}

/**
 * Uma denúncia: um usuário denuncia a galeria de outra pessoa (ou uma
 * foto/vídeo específico dela). Uma denúncia por usuário por galeria.
 * gallery_title é copiado na hora da denúncia para a fila continuar
 * legível mesmo depois que a galeria for removida.
 */
export interface Report {
  id: string
  gallery_id: string | null
  reporter_id: string
  owner_id: string
  photo_id: string | null
  gallery_title: string
  reason: ReportReason
  comment: string
  status: ReportStatus
  created_at: string
  updated_at: string
  reporter?: Profile
  owner?: Profile
}

/** Ação registrada no log de moderação. */
export type ModerationAction = 'review' | 'dismiss' | 'remove_gallery' | 'remove_photo'

export const MODERATION_ACTION_LABEL: Record<ModerationAction, string> = {
  review: 'Revisou o álbum denunciado',
  dismiss: 'Manteve o álbum (arquivou a denúncia)',
  remove_gallery: 'Removeu o álbum',
  remove_photo: 'Removeu uma música',
}

/** Uma linha do registro de moderação: tudo que o admin fez fica aqui. */
export interface ModerationLogEntry {
  id: string
  admin_id: string
  gallery_id: string | null
  report_id: string | null
  action: ModerationAction
  detail: string
  created_at: string
  admin?: Profile
}

/**
 * Um perfil de demonstração como o ADMINISTRADOR o vê na página
 * "Perfis demo" (só ele vê essa página). Para os outros usuários, esse
 * mesmo perfil aparece como um perfil normal: sem selo, sem aviso e
 * sem o nome de usuário interno.
 */
export interface DemoProfileSummary {
  id: string
  username: string | null
  display_name: string
  bio: string
  avatar_url: string | null
  created_at: string
  gallery_count: number
  account_type?: 'artist' | 'contractor' | 'producer'
  /** Pedidos/mensagens/amizades aguardando neste perfil demo (só o admin vê). */
  notifications_count?: number
}

/** Ação registrada no log de perfis demo (só o administrador vê). */
export type DemoAdminAction = 'create' | 'enter' | 'delete'

export const DEMO_ADMIN_ACTION_LABEL: Record<DemoAdminAction, string> = {
  create: 'Criou o perfil demo',
  enter: 'Entrou no perfil demo',
  delete: 'Excluiu o perfil demo',
}

/** Uma linha do registro de perfis demo. */
export interface DemoAdminLogEntry {
  id: string
  demo_username: string
  demo_display_name: string
  action: DemoAdminAction
  created_at: string
}

/** Pedido de amizade / amizade entre dois usuários. */
export type FriendshipStatus = 'pending' | 'accepted' | 'rejected'

export interface Friendship {
  id: string
  requester_id: string
  addressee_id: string
  status: FriendshipStatus
  created_at: string
  updated_at: string
}

/** Um bloqueio feito pelo usuário logado (só ele vê a própria lista). */
export interface UserBlock {
  blocker_id: string
  blocked_id: string
  created_at: string
}
