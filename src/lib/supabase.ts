import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseConfigured = Boolean(url && anonKey)

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url as string, anonKey as string)
  : null

/** URL pública de um arquivo de um bucket público. */
export function publicUrl(bucket: 'avatars' | 'album-tracks', path: string | null | undefined): string | null {
  if (!path || !supabase) return null
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

/**
 * Resolve a imagem a exibir: faixas de demonstração guardam uma URL externa
 * completa (https://picsum.photos/...) em avatar_url/storage_path, e nesse
 * caso a URL é usada como está; faixas reais guardam o caminho no Storage.
 */
export function resolveImageUrl(bucket: 'avatars' | 'album-tracks', path: string | null | undefined): string | null {
  if (!path) return null
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  return publicUrl(bucket, path)
}

/** Hash SHA-256 (hex) — usado para a senha opcional dos links de compartilhamento. */
export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** Token aleatório e seguro para links de compartilhamento. */
export function randomToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export function fileExt(name: string): string {
  const parts = name.split('.')
  return parts.length > 1 ? parts.pop()!.toLowerCase() : 'jpg'
}

/** Limite de tamanho por música: 50 MB (limite do plano gratuito do Supabase). */
export const AUDIO_MAX_BYTES = 50 * 1024 * 1024
export const VIDEO_MAX_BYTES = AUDIO_MAX_BYTES
/** Formatos de áudio aceitos no upload (por MIME e por extensão). */
export const AUDIO_MIME_TYPES = [
  'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg',
  'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/flac', 'audio/x-flac',
  'audio/opus', 'audio/webm',
]
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus', 'webm']

/** true se o arquivo é um áudio aceito para uma faixa do álbum. */
export function isAudioFile(file: File): boolean {
  if (file.type.startsWith('audio/')) return true
  return AUDIO_EXTENSIONS.includes(fileExt(file.name))
}

export function isVideoFile(file: File): boolean {
  return file.type === 'video/mp4' || file.type === 'video/webm'
}

/** Faixas do álbum são sempre áudio. */
export function detectMediaType(file: File): 'audio' | 'photo' | 'video' {
  if (isAudioFile(file)) return 'audio'
  if (isVideoFile(file)) return 'video'
  return 'photo'
}

/**
 * Valida uma música enviada para o álbum: áudio (MP3, WAV, OGG, M4A,
 * AAC, FLAC ou Opus), até 50 MB. Devolve a mensagem de erro em
 * português, ou null se o arquivo é válido.
 */
export function validateAlbumFile(file: File): string | null {
  if (!isAudioFile(file)) {
    return 'Formato não suportado. Envie a música em MP3, WAV, OGG, M4A, AAC, FLAC ou Opus.'
  }
  if (file.size > AUDIO_MAX_BYTES) {
    return 'A música é muito grande: o limite é de 50 MB por faixa. Envie um arquivo menor (MP3 costuma ficar bem menor que WAV).'
  }
  return null
}
export const validateGalleryFile = validateAlbumFile

/** Lê a duração de um áudio (em segundos, arredondada) a partir do arquivo. */
export function getAudioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => {
      const seconds = Number.isFinite(audio.duration) ? Math.round(audio.duration) : null
      URL.revokeObjectURL(url)
      resolve(seconds)
    }
    audio.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    audio.src = url
  })
}
export const getVideoDuration = getAudioDuration

/** Formata segundos como "0:42" ou "1:05:30". */
export function formatDuration(totalSeconds: number | null | undefined): string | null {
  if (totalSeconds == null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return null
  const s = Math.round(totalSeconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  return h > 0 ? `${h}:${mm}:${String(sec).padStart(2, '0')}` : `${mm}:${String(sec).padStart(2, '0')}`
}
