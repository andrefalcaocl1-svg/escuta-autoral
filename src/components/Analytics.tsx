import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/** Analytics do administrador: quem entrou, cadastros e atividade. */
export default function Analytics() {
  const [rows, setRows] = useState<{ label: string; value: number }[]>([])
  const [top, setTop] = useState<{ name: string; n: number }[]>([])
  const [people, setPeople] = useState<{ name: string; when: string }[]>([])
  useEffect(() => {
    if (!supabase) return
    void (async () => {
      const since = (days: number) => new Date(Date.now() - days * 86400000).toISOString()
      const count = async (table: string, col = 'created_at', from?: string) => {
        let q = supabase!.from(table).select('*', { count: 'exact', head: true })
        if (from) q = q.gte(col, from)
        const { count } = await q
        return count ?? 0
      }
      const [users, users7, users1, posts, posts7, comments, messages, albums] = await Promise.all([
        count('profiles'), count('profiles', 'created_at', since(7)), count('profiles', 'created_at', since(1)),
        count('feed_posts'), count('feed_posts', 'created_at', since(7)),
        count('feed_comments').catch(() => 0), count('messages'), count('galleries'),
      ])
      setRows([
        { label: 'Perfis cadastrados', value: users },
        { label: 'Cadastros nos últimos 7 dias', value: users7 },
        { label: 'Cadastros hoje', value: users1 },
        { label: 'Posts no feed', value: posts },
        { label: 'Posts nos últimos 7 dias', value: posts7 },
        { label: 'Comentários no feed', value: comments },
        { label: 'Mensagens no chat', value: messages },
        { label: 'Álbuns/galerias', value: albums },
      ])
      const { data: accessRows } = await supabase.from('profiles')
        .select('display_name, access_count').order('access_count', { ascending: false }).limit(10)
      setTop(((accessRows as { display_name: string; access_count: number }[]) ?? [])
        .map((x) => ({ name: x.display_name, n: x.access_count ?? 0 })))
      const { data } = await supabase.from('profiles')
        .select('display_name, created_at').order('created_at', { ascending: false }).limit(20)
      setPeople(((data as { display_name: string; created_at: string }[]) ?? [])
        .map((p) => ({ name: p.display_name, when: new Date(p.created_at).toLocaleString('pt-BR') })))
    })()
  }, [])
  return (
    <div>
      <h2>📊 Analytics</h2>
      <div className="card">
        {rows.map((r) => <p key={r.label} style={{ margin: '6px 0' }}><strong>{r.value}</strong> · {r.label}</p>)}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Quem acessa mais vezes</h3>
        {top.map((t, i) => <p key={i} style={{ margin: '6px 0' }}>{t.name} <span className="muted">· {t.n} acessos</span></p>)}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Perfis mais recentes</h3>
        {people.map((p, i) => <p key={i} style={{ margin: '6px 0' }}>{p.name} <span className="muted">· {p.when}</span></p>)}
      </div>
    </div>
  )
}
