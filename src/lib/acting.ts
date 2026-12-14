/** Projeto em uso (conta compartilhada), guardado no aparelho. */
export function actingProjectInfo(): { id: string; name: string } | null {
  try {
    const raw = localStorage.getItem('ea-acting-project')
    return raw ? (JSON.parse(raw) as { id: string; name: string }) : null
  } catch { return null }
}

/** Marca a mensagem como enviada pela conta do projeto/casa em uso. */
export function withActingPrefix(body: string): string {
  const acting = actingProjectInfo()
  return acting ? `[como:${acting.name}] ${body}` : body
}

/** Lê a marca: devolve quem aparece como autor e o texto limpo. */
export function parseActingPrefix(body: string): { asName: string | null; text: string } {
  const match = body.match(/^\[como:([^\]]+)\]\s*/)
  if (!match) return { asName: null, text: body }
  return { asName: match[1], text: body.slice(match[0].length) }
}
