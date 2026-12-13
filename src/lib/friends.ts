import { supabase } from './supabase'
import type { Friendship } from './types'

/**
 * Amizade e bloqueio — Escuta Autoral.
 *
 * O chat só funciona entre amigos (friendships.status = 'accepted') e
 * sem bloqueio entre os dois; a regra vale no banco (RLS), estas
 * funções são só o caminho da tela. Bloquear desfaz a amizade e revoga
 * os acessos às galerias entre os dois (trigger no banco).
 */

export interface Relation {
  friendship: Friendship | null
  /** true se EU bloqueei essa pessoa (não dá para saber se ela me bloqueou). */
  blockedByMe: boolean
}

export async function loadRelation(userId: string, otherId: string): Promise<Relation> {
  if (!supabase) return { friendship: null, blockedByMe: false }
  const [{ data: f }, { data: b }] = await Promise.all([
    supabase
      .from('friendships')
      .select('*')
      .or(
        `and(requester_id.eq.${userId},addressee_id.eq.${otherId}),and(requester_id.eq.${otherId},addressee_id.eq.${userId})`,
      )
      .maybeSingle(),
    supabase
      .from('user_blocks')
      .select('blocked_id')
      .eq('blocker_id', userId)
      .eq('blocked_id', otherId)
      .maybeSingle(),
  ])
  return { friendship: (f as Friendship | null) ?? null, blockedByMe: Boolean(b) }
}

function ensure() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

export async function sendFriendRequest(userId: string, otherId: string) {
  const client = ensure()
  // Se já houve um pedido recusado entre os dois, apaga a linha antiga
  // para poder pedir de novo (só existe uma linha por par de pessoas).
  const { friendship } = await loadRelation(userId, otherId)
  if (friendship?.status === 'rejected') {
    const { error } = await client.from('friendships').delete().eq('id', friendship.id)
    if (error) throw error
  } else if (friendship) {
    return
  }
  const { error } = await client.from('friendships').insert({
    requester_id: userId,
    addressee_id: otherId,
    status: 'pending',
  })
  if (error) throw error
}

export async function respondFriendRequest(friendshipId: string, accept: boolean) {
  const { error } = await ensure()
    .from('friendships')
    .update({ status: accept ? 'accepted' : 'rejected' })
    .eq('id', friendshipId)
  if (error) throw error
}

/** Cancelar pedido enviado ou desfazer amizade. */
export async function removeFriendship(friendshipId: string) {
  const { error } = await ensure().from('friendships').delete().eq('id', friendshipId)
  if (error) throw error
}

export async function blockUser(userId: string, otherId: string) {
  const { error } = await ensure().from('user_blocks').insert({
    blocker_id: userId,
    blocked_id: otherId,
  })
  if (error) throw error
}

export async function unblockUser(userId: string, otherId: string) {
  const { error } = await ensure()
    .from('user_blocks')
    .delete()
    .eq('blocker_id', userId)
    .eq('blocked_id', otherId)
  if (error) throw error
}
