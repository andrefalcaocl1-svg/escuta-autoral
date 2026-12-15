import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import LikersText from './LikersText'

interface Comment { id: string; user_id: string; body: string; created_at: string; name: string; likeCount: number; likedByMe: boolean; likerNames: string[] }

/** Comentários de um post do feed. */
export default function PostComments({ postId, userId }: { postId: string; userId: string }) {
  const [open, setOpen] = useState(false)
  const [comments, setComments] = useState<Comment[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    if (!supabase) return
    const { data } = await supabase.from('feed_comments')
      .select('id, user_id, body, created_at').eq('post_id', postId).order('created_at')
    const rows = (data as Omit<Comment, 'name' | 'likeCount' | 'likedByMe' | 'likerNames'>[]) ?? []
    const commentIds = rows.map((r) => r.id)
    const { data: likeRows } = commentIds.length
      ? await supabase.from('feed_comment_likes').select('comment_id, user_id').in('comment_id', commentIds)
      : { data: [] }
    const likes = (likeRows as { comment_id: string; user_id: string }[]) ?? []
    const ids = [...new Set([...rows.map((r) => r.user_id), ...likes.map((l) => l.user_id)])]
    const { data: profs } = ids.length
      ? await supabase.from('profiles').select('id, display_name').in('id', ids) : { data: [] }
    const name = new Map(((profs as { id: string; display_name: string }[]) ?? []).map((p) => [p.id, p.display_name]))
    setComments(rows.map((r) => {
      const mine = likes.filter((l) => l.comment_id === r.id)
      return {
        ...r,
        name: name.get(r.user_id) ?? 'Alguém',
        likeCount: mine.length,
        likedByMe: mine.some((l) => l.user_id === userId),
        likerNames: mine.map((l) => (l.user_id === userId ? 'você' : name.get(l.user_id) ?? 'Alguém')),
      }
    }))
  }
  useEffect(() => { void load() }, [postId])

  async function toggleLike(comment: Comment) {
    if (!supabase) return
    if (comment.likedByMe) {
      await supabase.from('feed_comment_likes').delete()
        .eq('comment_id', comment.id).eq('user_id', userId)
    } else {
      await supabase.from('feed_comment_likes')
        .insert({ comment_id: comment.id, user_id: userId })
    }
    void load()
  }

  async function send() {
    if (!supabase || !text.trim()) return
    setBusy(true)
    await supabase.from('feed_comments').insert({ post_id: postId, user_id: userId, body: text.trim() })
    setText(''); setBusy(false); void load()
  }

  return (
    <div style={{ marginTop: 8 }}>
      <button type="button" className="secondary" onClick={() => setOpen(!open)}>
        💬 Comentários{comments.length ? ` · ${comments.length}` : ''}
      </button>
      {open && (
        <div style={{ marginTop: 10 }}>
          {comments.map((c) => (
            <p key={c.id} style={{ margin: '6px 0' }}>
              <strong>{c.name}:</strong> {c.body}
              <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', marginLeft: 8, flexWrap: 'wrap' }}>
                <button type="button" className="secondary"
                  aria-label={c.likedByMe ? 'Descurtir comentário' : 'Curtir comentário'}
                  onClick={() => void toggleLike(c)}>
                  {c.likedByMe ? '❤️' : '🤍'}{c.likeCount > 0 ? ` ${c.likeCount}` : ''}
                </button>
                <LikersText names={c.likerNames} />
              </span>
              {c.user_id === userId && (
                <button type="button" className="secondary" style={{ marginLeft: 8 }}
                  onClick={() => void supabase?.from('feed_comments').delete().eq('id', c.id).then(() => load())}>
                  Apagar
                </button>
              )}
            </p>
          ))}
          {comments.length === 0 && <p className="muted">Nenhum comentário ainda. Seja o primeiro!</p>}
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escreva um comentário..."
              onKeyDown={(e) => { if (e.key === 'Enter') void send() }} style={{ flex: 1 }} />
            <button type="button" disabled={busy || !text.trim()} onClick={() => void send()}>Comentar</button>
          </div>
        </div>
      )}
    </div>
  )
}
