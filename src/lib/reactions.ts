import type { SupabaseClient } from '@supabase/supabase-js'
import { REACTION_EMOJIS } from './types.ts'

export interface ReactionRow {
  photo_id: string
  user_id: string
  emoji: string
  created_at: string
}

export interface ReactionSummary {
  counts: Record<string, number>
  myEmoji: string | null
}

/**
 * Resume as reações de uma música contando cada usuário UMA só vez.
 *
 * Por que isso existe: bancos antigos (ou uma condição de corrida) podem
 * ter mais de uma linha para o mesmo (photo_id, user_id). Sem este
 * desempate, o mesmo usuário seria contado em dois emojis ao mesmo
 * tempo — parecendo que ele reagiu várias vezes. Aqui fica só a reação
 * mais recente de cada usuário, e a contagem é feita sobre ela.
 */
export function summarizeReactions(
  rows: ReactionRow[],
  userId: string,
): ReactionSummary {
  const latest = new Map<string, ReactionRow>()
  for (const row of rows) {
    const prev = latest.get(row.user_id)
    if (!prev) {
      latest.set(row.user_id, row)
      continue
    }
    // created_at igual: vale a última linha recebida (a mais recente).
    if ((row.created_at ?? '') >= (prev.created_at ?? '')) {
      latest.set(row.user_id, row)
    }
  }
  const counts: Record<string, number> = {}
  let myEmoji: string | null = null
  for (const row of latest.values()) {
    counts[row.emoji] = (counts[row.emoji] ?? 0) + 1
    if (row.user_id === userId) myEmoji = row.emoji
  }
  return { counts, myEmoji }
}

/**
 * A troca de reação como ela DEVE se comportar (especificação testada
 * em scripts/test-reactions.mjs): tocar no mesmo emoji remove a reação;
 * tocar noutro emoji SUBSTITUI a anterior — nunca soma uma segunda.
 * Devolve as linhas resultantes, com no máximo uma por usuário por música.
 */
export function applyToggle(
  rows: ReactionRow[],
  photoId: string,
  userId: string,
  emoji: string,
): ReactionRow[] {
  const mine = rows.find(
    (r) => r.photo_id === photoId && r.user_id === userId,
  )
  const rest = rows.filter(
    (r) => !(r.photo_id === photoId && r.user_id === userId),
  )
  if (mine && mine.emoji === emoji) return rest
  return [
    ...rest,
    {
      photo_id: photoId,
      user_id: userId,
      emoji,
      created_at: new Date().toISOString(),
    },
  ]
}

/** Nome do evento que sincroniza as barras de reação da mesma música. */
export const REACTION_CHANGED_EVENT = 'escuta-autoral:reactions-changed'

/**
 * Avisa todas as barras de reação desta foto (grade E visualização
 * ampliada, que ficam montadas ao mesmo tempo) que a reação mudou, para
 * elas recarregarem. Sem isso, a grade continuava mostrando a reação
 * antiga depois de trocar no modo ampliado — parecendo que a pessoa
 * tinha reagido com dois emojis.
 */
export function notifyReactionChanged(photoId: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent(REACTION_CHANGED_EVENT, { detail: { photoId } }),
  )
}

export function onReactionChanged(
  photoId: string,
  cb: () => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined
  const handler = (e: Event) => {
    if ((e as CustomEvent).detail?.photoId === photoId) cb()
  }
  window.addEventListener(REACTION_CHANGED_EVENT, handler)
  return () => window.removeEventListener(REACTION_CHANGED_EVENT, handler)
}

function isFunctionMissingError(error: {
  code?: string
  message?: string
}): boolean {
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    /toggle_photo_reaction.*(does not exist|not found)|could not find the function/i.test(
      error.message ?? '',
    )
  )
}

/**
 * Troca a reação do usuário numa música, devolvendo o emoji que ficou
 * ativo (ou null se a reação foi removida).
 *
 * Caminho preferido: a função SQL `toggle_photo_reaction` (ver
 * supabase/schema.sql), que faz tudo numa só transação atômica —
 * verifica o acesso, apaga se for o mesmo emoji, ou faz upsert com
 * onConflict (photo_id, user_id) se for outro. Assim, mesmo com dois
 * toques ao mesmo tempo (grade + ampliada), só fica uma reação.
 *
 * Caminho de reserva (banco antigo, sem rodar o schema.sql novo):
 * o mesmo upsert/delete direto na tabela, que também usa a constraint
 * unique (photo_id, user_id) — nunca cria uma segunda linha.
 */
export async function toggleReaction(
  client: SupabaseClient,
  photoId: string,
  userId: string,
  emoji: string,
  myEmoji: string | null,
): Promise<string | null> {
  const { data, error } = await client.rpc('toggle_photo_reaction', {
    p_photo_id: photoId,
    p_emoji: emoji,
  })
  if (!error) return (data as string | null) ?? null
  if (!isFunctionMissingError(error)) throw error

  if (myEmoji === emoji) {
    const { error: delError } = await client
      .from('photo_reactions')
      .delete()
      .eq('photo_id', photoId)
      .eq('user_id', userId)
    if (delError) throw delError
    return null
  }
  const { error: upsertError } = await client.from('photo_reactions').upsert(
    { photo_id: photoId, user_id: userId, emoji },
    { onConflict: 'photo_id,user_id' },
  )
  if (upsertError) throw upsertError
  return emoji
}

export { REACTION_EMOJIS }
