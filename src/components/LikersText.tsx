import { useState } from 'react'

/** "Curtido por Ana, Paula e mais 3" — tocando no "e mais N" (ou no
 * texto) mostra todos os nomes; tocando de novo, recolhe. */
export default function LikersText({ names }: { names: string[] }) {
  const [expanded, setExpanded] = useState(false)
  if (!names.length) return null
  const shown = expanded ? names : names.slice(0, 3)
  const extra = names.length - shown.length
  return (
    <button
      type="button"
      className="muted"
      style={{ background: 'none', border: 'none', padding: 0, fontSize: 13, cursor: names.length > 3 ? 'pointer' : 'default', textAlign: 'left' }}
      title={names.length > 3 ? (expanded ? 'Mostrar menos' : 'Ver todos que curtiram') : undefined}
      onClick={() => { if (names.length > 3) setExpanded(!expanded) }}
    >
      Curtido por {shown.join(', ')}
      {extra > 0 ? <u>{` e mais ${extra}`}</u> : ''}
      {expanded && names.length > 3 ? <u> · mostrar menos</u> : ''}
    </button>
  )
}
