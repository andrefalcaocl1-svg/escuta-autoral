import { useEffect, useState } from 'react'

let cache: string[] | null = null

/** Campo de cidade com sugestões oficiais do IBGE (nome sempre certo). */
export default function CityInput({ value, onChange, placeholder }: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  const [cities, setCities] = useState<string[]>(cache ?? [])
  useEffect(() => {
    if (cache) return
    void fetch('https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome')
      .then((r) => r.json())
      .then((data: { nome: string; microrregiao?: { mesorregiao?: { UF?: { sigla?: string } } } }[]) => {
        cache = data.map((m) => {
          const uf = m.microrregiao?.mesorregiao?.UF?.sigla
          return uf ? `${m.nome} - ${uf}` : m.nome
        })
        setCities(cache)
      })
      .catch(() => undefined)
  }, [])
  const q = value.trim().toLowerCase()
  const suggestions = q.length >= 2
    ? cities.filter((c) => c.toLowerCase().includes(q)).slice(0, 30) : []
  return (
    <>
      <input value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? 'Ex.: Rio de Janeiro - RJ'} list="ea-cidades" autoComplete="off" />
      <datalist id="ea-cidades">
        {suggestions.map((c) => <option key={c} value={c} />)}
      </datalist>
    </>
  )
}
