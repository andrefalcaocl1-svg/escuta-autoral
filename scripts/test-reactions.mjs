/**
 * Teste da regra "uma reação por usuário por foto/vídeo".
 * Rode com: npm run test:reactions
 *
 * Não precisa de Supabase real: usa um cliente falso que imita o
 * comportamento do PostgREST (upsert com onConflict e RPC) sobre uma
 * loja em memória, e testa a lógica real de src/lib/reactions.ts.
 *
 * Cenário principal: reagir com ❤️ e depois com 🔥 na mesma foto
 * tem que deixar só 🔥 (❤️ 0, 🔥 1); tocar de novo em 🔥 remove tudo.
 */
import assert from 'node:assert/strict'
import {
  applyToggle,
  summarizeReactions,
  toggleReaction,
} from '../src/lib/reactions.ts'

const PHOTO = 'photo-1'
const USER_A = 'user-a'
const USER_B = 'user-b'

/** Loja em memória: uma linha por (photo_id, user_id), como a tabela. */
function createStore(initial = []) {
  const map = new Map()
  for (const row of initial) map.set(`${row.photo_id}:${row.user_id}`, { ...row })
  return map
}

function rowsOf(store) {
  return [...store.values()]
}

function countsOf(store, userId) {
  return summarizeReactions(rowsOf(store), userId)
}

/** Cliente falso: imita o supabase-js o suficiente para o toggle. */
function createFakeClient(store, { rpcAvailable = true } = {}) {
  const calls = { rpc: [], upsert: [] }
  return {
    calls,
    async rpc(name, args) {
      calls.rpc.push({ name, args })
      if (!rpcAvailable) {
        return {
          data: null,
          error: {
            code: 'PGRST202',
            message: 'Could not find the function public.toggle_photo_reaction',
          },
        }
      }
      // Mesma lógica da função SQL toggle_photo_reaction: atômica,
      // apaga se for o mesmo emoji, senão faz upsert por (photo, user).
      const key = `${args.p_photo_id}:${USER_A}`
      const current = store.get(key)
      if (current && current.emoji === args.p_emoji) {
        store.delete(key)
        return { data: null, error: null }
      }
      store.set(key, {
        photo_id: args.p_photo_id,
        user_id: USER_A,
        emoji: args.p_emoji,
        created_at: new Date().toISOString(),
      })
      return { data: args.p_emoji, error: null }
    },
    from() {
      // Query builder mínimo e "thenable": só executa ao dar await.
      const filters = []
      let op = null
      let payload = null
      const query = {
        select() {
          op = 'select'
          return query
        },
        eq(col, val) {
          filters.push([col, val])
          return query
        },
        delete() {
          op = 'delete'
          return query
        },
        upsert(row, options) {
          op = 'upsert'
          payload = { row, options }
          calls.upsert.push(options)
          return query
        },
        then(resolve) {
          const match = (r) => filters.every(([c, v]) => r[c] === v)
          if (op === 'select') {
            resolve({ data: rowsOf(store).filter(match), error: null })
          } else if (op === 'delete') {
            for (const r of rowsOf(store)) if (match(r)) store.delete(`${r.photo_id}:${r.user_id}`)
            resolve({ error: null })
          } else if (op === 'upsert') {
            const { row, options } = payload
            assert.equal(options.onConflict, 'photo_id,user_id')
            const key = `${row.photo_id}:${row.user_id}`
            store.set(key, { ...store.get(key), ...row, created_at: new Date().toISOString() })
            resolve({ error: null })
          } else {
            resolve({ error: null })
          }
        },
      }
      return query
    },
  }
}

let passed = 0
function check(name, fn) {
  fn()
  passed += 1
  console.log(`ok - ${name}`)
}

async function checkAsync(name, fn) {
  await fn()
  passed += 1
  console.log(`ok - ${name}`)
}

// 1) Resumo: linhas duplicadas antigas do mesmo usuário contam uma só vez.
check('resumo conta cada usuário uma só vez (duplicata antiga)', () => {
  const summary = summarizeReactions(
    [
      { photo_id: PHOTO, user_id: USER_A, emoji: '❤️', created_at: '2026-01-01T00:00:00Z' },
      { photo_id: PHOTO, user_id: USER_A, emoji: '🔥', created_at: '2026-01-02T00:00:00Z' },
      { photo_id: PHOTO, user_id: USER_B, emoji: '❤️', created_at: '2026-01-01T00:00:00Z' },
    ],
    USER_A,
  )
  assert.deepEqual(summary.counts, { '🔥': 1, '❤️': 1 })
  assert.equal(summary.myEmoji, '🔥')
})

// 2) Função pura: ❤️ depois 🔥 deixa só 🔥; 🔥 de novo remove tudo.
check('applyToggle: ❤️ -> 🔥 -> (remover)', () => {
  let rows = []
  rows = applyToggle(rows, PHOTO, USER_A, '❤️')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].emoji, '❤️')
  rows = applyToggle(rows, PHOTO, USER_A, '🔥')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].emoji, '🔥')
  const summary = summarizeReactions(rows, USER_A)
  assert.deepEqual(summary.counts, { '🔥': 1 })
  assert.equal(summary.counts['❤️'] ?? 0, 0)
  assert.equal(summary.myEmoji, '🔥')
  rows = applyToggle(rows, PHOTO, USER_A, '🔥')
  assert.equal(rows.length, 0)
})

// 3) toggleReaction via RPC atômica: mesma sequência, uma linha só.
await checkAsync('toggleReaction via RPC: ❤️ -> 🔥 -> remover', async () => {
  const store = createStore()
  const client = createFakeClient(store, { rpcAvailable: true })
  let result = await toggleReaction(client, PHOTO, USER_A, '❤️', null)
  assert.equal(result, '❤️')
  assert.equal(store.size, 1)
  result = await toggleReaction(client, PHOTO, USER_A, '🔥', '❤️')
  assert.equal(result, '🔥')
  assert.equal(store.size, 1)
  assert.equal([...store.values()][0].emoji, '🔥')
  let summary = countsOf(store, USER_A)
  assert.equal(summary.counts['❤️'] ?? 0, 0)
  assert.equal(summary.counts['🔥'], 1)
  assert.equal(summary.myEmoji, '🔥')
  result = await toggleReaction(client, PHOTO, USER_A, '🔥', '🔥')
  assert.equal(result, null)
  assert.equal(store.size, 0)
})

// 4) toggleReaction sem a RPC (banco antigo): usa upsert com onConflict.
await checkAsync('toggleReaction sem RPC: usa upsert onConflict e troca', async () => {
  const store = createStore()
  const client = createFakeClient(store, { rpcAvailable: false })
  let result = await toggleReaction(client, PHOTO, USER_A, '❤️', null)
  assert.equal(result, '❤️')
  assert.equal(client.calls.upsert.length, 1)
  assert.deepEqual(client.calls.upsert[0], { onConflict: 'photo_id,user_id' })
  result = await toggleReaction(client, PHOTO, USER_A, '🔥', '❤️')
  assert.equal(result, '🔥')
  assert.equal(store.size, 1)
  const summary = countsOf(store, USER_A)
  assert.equal(summary.counts['❤️'] ?? 0, 0)
  assert.equal(summary.counts['🔥'], 1)
  result = await toggleReaction(client, PHOTO, USER_A, '🔥', '🔥')
  assert.equal(result, null)
  assert.equal(store.size, 0)
})

// 5) Dois usuários: cada um conta uma vez; A trocar não afeta B.
await checkAsync('dois usuários contam uma vez cada', async () => {
  const store = createStore([
    { photo_id: PHOTO, user_id: USER_B, emoji: '🔥', created_at: '2026-01-01T00:00:00Z' },
  ])
  const client = createFakeClient(store, { rpcAvailable: true })
  await toggleReaction(client, PHOTO, USER_A, '❤️', null)
  let summary = countsOf(store, USER_A)
  assert.deepEqual(summary.counts, { '❤️': 1, '🔥': 1 })
  await toggleReaction(client, PHOTO, USER_A, '🔥', '❤️')
  summary = countsOf(store, USER_A)
  assert.deepEqual(summary.counts, { '🔥': 2 })
  assert.equal(summary.myEmoji, '🔥')
})

console.log(`\n${passed} testes passaram.`)
