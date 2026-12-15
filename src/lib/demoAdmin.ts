import { supabase } from './supabase'
import type { DemoAdminLogEntry, DemoProfileSummary } from './types'

/**
 * Página "Perfis demo" — só o administrador.
 *
 * Criar, listar, entrar e excluir perfis de demonstração passa pela
 * Edge Function `admin-demo-profiles`, que roda no servidor do Supabase
 * e confere, em toda chamada, que quem chamou é administrador. O site
 * nunca recebe e-mail nem senha de perfil demo: para entrar, a função
 * devolve só um token temporário de uso único.
 *
 * Para os outros usuários, um perfil demo aparece como um perfil
 * normal: sem selo, sem aviso e sem nome de usuário público.
 */

const FUNCTION_NAME = 'admin-demo-profiles'
const ADMIN_RETURN_KEY = 'escuta-autoral-admin-return'

export interface AdminReturn {
  admin_id: string
  admin_name: string
  access_token: string
  refresh_token: string
  demo_username: string
  demo_name: string
}

interface DemoListResponse {
  profiles: DemoProfileSummary[]
  logs: DemoAdminLogEntry[]
}

interface DemoCreateResponse {
  profile: DemoProfileSummary
}

interface DemoEnterResponse {
  token_hash: string
  type: 'magiclink'
  profile: DemoProfileSummary
}

async function functionErrorMessage(error: unknown): Promise<string> {
  const fallback = 'Não foi possível falar com a função de perfis demo. Confira se a Edge Function "admin-demo-profiles" foi criada no Supabase (Edge Functions → Deploy a new function → Via Editor) e se o schema.sql atualizado foi rodado.'
  if (!error || typeof error !== 'object') return fallback
  const context = (error as { context?: unknown }).context
  if (context && typeof context === 'object' && 'json' in context) {
    try {
      const body = await (context as Response).clone().json() as { error?: unknown }
      if (typeof body.error === 'string' && body.error) return body.error
    } catch {
      // Segue para a mensagem genérica abaixo.
    }
  }
  const message = (error as { message?: unknown }).message
  if (typeof message === 'string' && message && !/failed to send|fetch/i.test(message)) {
    return message
  }
  return fallback
}

async function invokeDemoAdmin<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase não configurado.')
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, { body })
  if (error) throw new Error(await functionErrorMessage(error))
  const payload = data as T & { error?: unknown }
  if (payload && typeof payload === 'object' && typeof payload.error === 'string' && payload.error) {
    throw new Error(payload.error)
  }
  return payload
}

export function listDemoProfiles(): Promise<DemoListResponse> {
  return invokeDemoAdmin<DemoListResponse>({ action: 'list' })
}

export async function createDemoProfile(displayName: string, bio: string, accountType: 'artist' | 'contractor' | 'producer' = 'artist'): Promise<DemoProfileSummary> {
  const data = await invokeDemoAdmin<DemoCreateResponse>({
    action: 'create',
    display_name: displayName,
    bio,
    account_type: accountType,
  })
  return data.profile
}

export async function deleteDemoProfile(profile: DemoProfileSummary): Promise<void> {
  await invokeDemoAdmin({
    action: 'delete',
    profile_id: profile.id,
    username: profile.username ?? undefined,
  })
}

export function getAdminReturn(): AdminReturn | null {
  try {
    const raw = window.sessionStorage.getItem(ADMIN_RETURN_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<AdminReturn>
    if (!parsed.admin_id || !parsed.access_token || !parsed.refresh_token) return null
    return {
      admin_id: parsed.admin_id,
      admin_name: parsed.admin_name ?? 'administrador',
      access_token: parsed.access_token,
      refresh_token: parsed.refresh_token,
      demo_username: parsed.demo_username ?? '',
      demo_name: parsed.demo_name ?? 'perfil demo',
    }
  } catch {
    return null
  }
}

export function clearAdminReturn(): void {
  try {
    window.sessionStorage.removeItem(ADMIN_RETURN_KEY)
  } catch {
    // Sem sessionStorage, nada para limpar.
  }
}

/**
 * Entra num perfil demo pelo nome de usuário interno (ou pelo id, quando
 * o administrador clica em "Entrar" na lista). Guarda a sessão do
 * administrador só nesta aba (sessionStorage) para o botão "Voltar para
 * minha conta" funcionar sem pedir login de novo.
 */
export async function enterDemoProfile(input: { username?: string; profileId?: string; adminName?: string }): Promise<DemoProfileSummary> {
  if (!supabase) throw new Error('Supabase não configurado.')

  const { data: sessionData } = await supabase.auth.getSession()
  const adminSession = sessionData.session
  if (!adminSession) throw new Error('Entre com a sua conta de administrador para usar a página de perfis demo.')

  const data = await invokeDemoAdmin<DemoEnterResponse>({
    action: 'enter',
    username: input.username,
    profile_id: input.profileId,
  })
  if (!data.token_hash) throw new Error('A função de perfis demo não devolveu a entrada temporária.')

  const adminReturn: AdminReturn = {
    admin_id: adminSession.user.id,
    admin_name: input.adminName?.trim() || 'administrador',
    access_token: adminSession.access_token,
    refresh_token: adminSession.refresh_token,
    demo_username: data.profile.username ?? input.username ?? '',
    demo_name: data.profile.display_name,
  }
  try {
    window.sessionStorage.setItem(ADMIN_RETURN_KEY, JSON.stringify(adminReturn))
  } catch {
    // Se não der para guardar, ainda entra no perfil demo; para voltar,
    // basta sair e entrar de novo com a conta de administrador.
  }

  const { error } = await supabase.auth.verifyOtp({
    type: 'magiclink',
    token_hash: data.token_hash,
  })
  if (error) {
    clearAdminReturn()
    throw new Error(`Não foi possível entrar no perfil demo: ${error.message}`)
  }
  return data.profile
}

/** Volta do perfil demo para a conta de administrador guardada nesta aba. */
export async function returnToAdmin(): Promise<void> {
  if (!supabase) throw new Error('Supabase não configurado.')
  const adminReturn = getAdminReturn()
  if (!adminReturn) throw new Error('Não achei a sua conta de administrador guardada nesta aba. Saia e entre de novo com ela.')
  const { error } = await supabase.auth.setSession({
    access_token: adminReturn.access_token,
    refresh_token: adminReturn.refresh_token,
  })
  if (error) {
    clearAdminReturn()
    throw new Error('A sessão de administrador guardada expirou. Saia e entre de novo com a sua conta de administrador.')
  }
  clearAdminReturn()
}

/** Entra no perfil de outro artista/banda com pedido já aceito pelo dono. */
export async function enterSharedProfile(profileId: string, myName?: string): Promise<void> {
  if (!supabase) throw new Error('Supabase não configurado.')
  const { data: sessionData } = await supabase.auth.getSession()
  const mySession = sessionData.session
  if (!mySession) throw new Error('Entre com a sua conta primeiro.')
  const data = await invokeDemoAdmin<DemoEnterResponse>({ action: 'enter_shared', profile_id: profileId })
  if (!data.token_hash) throw new Error('Não foi possível entrar nesse perfil.')
  const adminReturn: AdminReturn = {
    admin_id: mySession.user.id,
    admin_name: myName?.trim() || 'minha conta',
    access_token: mySession.access_token,
    refresh_token: mySession.refresh_token,
    demo_username: data.profile.username ?? '',
    demo_name: data.profile.display_name,
  }
  try { window.sessionStorage.setItem(ADMIN_RETURN_KEY, JSON.stringify(adminReturn)) } catch { /* segue */ }
  const { error } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: data.token_hash })
  if (error) { clearAdminReturn(); throw new Error(`Não foi possível entrar nesse perfil: ${error.message}`) }
}
