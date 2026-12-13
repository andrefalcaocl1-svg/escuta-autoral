/**
 * Formata o erro do Supabase para mostrar na tela.
 * O erro do Supabase (PostgrestError) NÃO é instanceof Error, então o
 * padrão antigo `err instanceof Error ? err.message : 'Erro genérico'`
 * escondia o motivo real (ex.: "permission denied", "violates foreign
 * key"). Esta função extrai mensagem + código + detalhes quando existem.
 */
export function formatSupabaseError(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const e = err as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown }
    const msg = typeof e.message === 'string' && e.message ? e.message : ''
    if (msg) {
      const code = typeof e.code === 'string' && e.code ? ` (código ${e.code})` : ''
      const details = typeof e.details === 'string' && e.details ? ` — ${e.details}` : ''
      return `${msg}${code}${details}`
    }
  }
  if (err instanceof Error && err.message) return err.message
  return fallback
}
