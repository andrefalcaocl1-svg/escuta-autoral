import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Perfis de demonstração — Escuta Autoral.
 *
 * Atraso da aceitação automática de pedidos de amizade para perfis demo
 * (em minutos). Mude aqui E no padrão da função SQL
 * public.accept_demo_friend_requests() em supabase/schema.sql.
 * Os álbuns são públicos, então não há pedido de acesso para aprovar.
 */
export const DEMO_AUTO_APPROVE_DELAY_MINUTES = 3

/**
 * Envia (no servidor, via função SQL) a mensagem de boas-vindas/teste da
 * Débora para o primeiro usuário real que já criou um álbum — uma única
 * vez por usuário (a função SQL verifica se já existe mensagem dela para
 * essa pessoa e não duplica). A mensagem é neutra, de boas-vindas ao site
 * e convite para testar o chat. Se ainda não houver usuário real com
 * álbum, não envia nada.
 *
 * Chamado junto com as outras automações de demonstração ao abrir o app
 * e a cada 60 s (ver App.tsx). Sem pg_cron, a mensagem chega na primeira
 * verificação depois que a primeiro álbum real existe, com o app aberto.
 */
export async function runDeboraWelcomeMessage(
  client: SupabaseClient | null,
): Promise<number> {
  if (!client) return 0
  try {
    const { data, error } = await client.rpc('send_debora_welcome_message')
    if (error) return 0
    return typeof data === 'number' ? data : 0
  } catch {
    return 0
  }
}

/**
 * Aceita (no servidor, via função SQL) pedidos de amizade pendentes
 * feitos para perfis de demonstração há pelo menos
 * DEMO_AUTO_APPROVE_DELAY_MINUTES, para dar para testar o chat com o
 * perfil demo. Pedidos para usuários reais nunca são aceitos por aqui.
 */
export async function runDemoFriendAcceptance(
  client: SupabaseClient | null,
  delayMinutes: number = DEMO_AUTO_APPROVE_DELAY_MINUTES,
): Promise<number> {
  if (!client) return 0
  try {
    const { data, error } = await client.rpc('accept_demo_friend_requests', {
      p_delay_minutes: delayMinutes,
    })
    if (error) return 0
    return typeof data === 'number' ? data : 0
  } catch {
    return 0
  }
}
