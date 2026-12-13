import { useCallback, useEffect, useState } from 'react'
import AlbumLikeButton from './AlbumLikeButton'
import { resolveImageUrl, supabase } from '../lib/supabase'
import { formatSupabaseError } from '../lib/errors'
import UserChip from './UserChip'
import { YoutubeEmbed, youtubeIdFromUrl } from './YoutubeVideos'
import LinkEmbed, { canEmbed } from './LinkEmbed'
import AlbumPlayer from './AlbumPlayer'
import { AlbumCoverImage } from './AlbumCover'
import { playInMiniPlayer } from './MiniPlayer'
import { sortTracks, type Photo } from '../lib/types'

interface FeedPost {
  id: string
  author_id: string | null
  kind: 'post' | 'gallery' | 'user' | 'youtube'
  body: string
  image_url: string | null
  link_url: string | null
  gallery_id: string | null
  project_id?: string | null
  projectName?: string | null
  albumTitle?: string | null
  albumCover?: string | null
  albumOwnerId?: string | null
  albumTracks?: Photo[]
  created_at: string
  author: { display_name: string; avatar_url: string | null } | null
}

interface Announcement {
  id?: string
  kind: 'news' | 'agenda'
  title: string
  body: string
  link_url: string
  created_at: string
}

type FeedItem =
  | { type: 'post'; at: number; post: FeedPost }
  | { type: 'announcement'; at: number; announcement: Announcement }

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 0) return new Date(iso).toLocaleDateString('pt-BR')
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'agora mesmo'
  if (min < 60) return `há ${min} min`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `há ${days} ${days === 1 ? 'dia' : 'dias'}`
  return new Date(iso).toLocaleDateString('pt-BR')
}

export default function Feed({
  userId,
  isAdmin,
  onViewProfile,
  actingProject,
}: {
  userId: string
  isAdmin: boolean
  onViewProfile: (id: string) => void
  actingProject?: { id: string; name: string } | null
}) {
  const [items, setItems] = useState<FeedItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [link, setLink] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [posting, setPosting] = useState(false)
  const [expandedAlbums, setExpandedAlbums] = useState<Set<string>>(new Set())
  const [likes, setLikes] = useState<Record<string, { count: number; mine: boolean; names: string[] }>>({})

  const load = useCallback(async () => {
    if (!supabase) return
    const [postsRes, announcements] = await Promise.all([
      supabase
        .from('feed_posts')
        .select('id, author_id, kind, body, image_url, link_url, gallery_id, project_id, created_at')
        .order('created_at', { ascending: false })
        .limit(100),
      fetch('/feed-anuncios.json')
        .then((r) => (r.ok ? (r.json() as Promise<Announcement[]>) : []))
        .catch(() => [] as Announcement[]),
    ])
    if (postsRes.error) {
      setError(formatSupabaseError(postsRes.error, 'Erro ao carregar o feed.'))
    } else {
      setError('')
    }
    const rawPosts = (postsRes.data as unknown as Omit<FeedPost, 'author'>[]) ?? []
    const authorIds = [...new Set(rawPosts.map((p) => p.author_id).filter(Boolean))] as string[]
    const { data: authors } = authorIds.length
      ? await supabase.from('profiles').select('id, display_name, avatar_url').in('id', authorIds)
      : { data: [] }
    const authorById = new Map(
      ((authors as { id: string; display_name: string; avatar_url: string | null }[]) ?? []).map(
        (a) => [a.id, { display_name: a.display_name, avatar_url: a.avatar_url }],
      ),
    )
    const projectIds = [...new Set(rawPosts.map((p) => p.project_id).filter(Boolean))] as string[]
    const { data: projectRows } = projectIds.length
      ? await supabase.from('projects').select('id, name, kind').in('id', projectIds)
      : { data: [] }
    const projectById = new Map(((projectRows as { id: string; name: string; kind: string }[]) ?? [])
      .map((pr) => [pr.id, `${pr.kind === 'venue' ? '🏠' : '🎸'} ${pr.name}`]))
    const albumIds = [...new Set(rawPosts.map((p) => p.gallery_id).filter(Boolean))] as string[]
    const [{ data: albumRows }, { data: trackRows }] = albumIds.length
      ? await Promise.all([
          supabase.from('galleries').select('id, title, cover_path, owner_id').in('id', albumIds),
          supabase.from('photos').select('*').in('gallery_id', albumIds),
        ])
      : [{ data: [] }, { data: [] }]
    const albumById = new Map(((albumRows as { id: string; title: string; cover_path: string | null; owner_id: string }[]) ?? [])
      .map((a) => [a.id, a]))
    const tracksByAlbum = new Map<string, Photo[]>()
    for (const t of ((trackRows as Photo[]) ?? [])) {
      tracksByAlbum.set(t.gallery_id, [...(tracksByAlbum.get(t.gallery_id) ?? []), t])
    }
    const posts: FeedPost[] = rawPosts.map((p) => ({
      albumTitle: p.gallery_id ? (albumById.get(p.gallery_id)?.title ?? null) : null,
      albumCover: p.gallery_id ? (albumById.get(p.gallery_id)?.cover_path ?? null) : null,
      albumOwnerId: p.gallery_id ? (albumById.get(p.gallery_id)?.owner_id ?? null) : null,
      albumTracks: p.gallery_id ? sortTracks(tracksByAlbum.get(p.gallery_id) ?? []) : [],
      projectName: p.project_id ? (projectById.get(p.project_id) ?? null) : null,
      ...p,
      author: p.author_id ? (authorById.get(p.author_id) ?? null) : null,
    }))
    const merged: FeedItem[] = [
      ...posts.map((post) => ({
        type: 'post' as const,
        at: new Date(post.created_at).getTime(),
        post,
      })),
      ...announcements.map((announcement) => ({
        type: 'announcement' as const,
        // Anúncio com data no futuro não pode passar na frente dos
        // posts novos: no máximo, ele vale como "agora".
        at: Math.min(new Date(announcement.created_at).getTime(), Date.now()),
        announcement,
      })),
    ].sort((a, b) => b.at - a.at)
    setItems(merged)
    const { data: likeRows } = await supabase
      .from('feed_likes')
      .select('post_id, announcement_key, user_id')
      .limit(5000)
    const rows = (likeRows as { post_id: string | null; announcement_key: string | null; user_id: string }[]) ?? []
    const likerIds = [...new Set(rows.map((r) => r.user_id))]
    const { data: likerProfiles } = likerIds.length
      ? await supabase.from('profiles').select('id, display_name').in('id', likerIds)
      : { data: [] }
    const likerName = new Map(((likerProfiles as { id: string; display_name: string }[]) ?? []).map((pr) => [pr.id, pr.display_name]))
    const likeMap: Record<string, { count: number; mine: boolean; names: string[] }> = {}
    for (const row of rows) {
      const key = row.post_id ? `post:${row.post_id}` : `ann:${row.announcement_key}`
      const entry = likeMap[key] ?? { count: 0, mine: false, names: [] }
      entry.count += 1
      if (row.user_id === userId) entry.mine = true
      entry.names.push(row.user_id === userId ? 'você' : likerName.get(row.user_id) ?? 'Alguém')
      likeMap[key] = entry
    }
    setLikes(likeMap)
    setLoading(false)
  }, [userId])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 30000)
    return () => clearInterval(timer)
  }, [load])

  async function publish() {
    if (!supabase || posting) return
    const body = text.trim()
    const linkUrl = link.trim()
    if (!body && !photo && !linkUrl) {
      setError('Escreva alguma coisa, escolha uma foto ou cole um link.')
      return
    }
    if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
      setError('O link precisa começar com http:// ou https://')
      return
    }
    setPosting(true)
    setError('')
    try {
      let imageUrl: string | null = null
      if (photo) {
        const safeName =
          photo.name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9._-]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '') || 'foto'
        const path = `${userId}/feed/${crypto.randomUUID()}-${safeName}`
        const { error: upErr } = await supabase.storage.from('album-tracks').upload(path, photo)
        if (upErr) throw upErr
        imageUrl = path
      }
      const { error: insErr } = await supabase.from('feed_posts').insert({
        author_id: userId,
        project_id: actingProject?.id ?? null,
        kind: 'post',
        body,
        image_url: imageUrl,
        link_url: linkUrl || null,
      })
      if (insErr) throw insErr
      setText('')
      setLink('')
      setPhoto(null)
      await load()
    } catch (err) {
      setError(formatSupabaseError(err, 'Erro ao postar no feed.'))
    } finally {
      setPosting(false)
    }
  }

  async function toggleLike(key: string, postId: string | null, announcementKey: string | null) {
    if (!supabase) return
    const current = likes[key] ?? { count: 0, mine: false, names: [] }
    setLikes((prev) => ({
      ...prev,
      [key]: {
        count: current.count + (current.mine ? -1 : 1),
        mine: !current.mine,
        names: current.mine ? current.names.filter((n) => n !== 'você') : [...current.names, 'você'],
      },
    }))
    let likeErr = null
    if (current.mine) {
      const del = supabase.from('feed_likes').delete().eq('user_id', userId)
      const res = postId
        ? await del.eq('post_id', postId)
        : await del.eq('announcement_key', announcementKey)
      likeErr = res.error
    } else {
      const res = await supabase
        .from('feed_likes')
        .insert({ post_id: postId, announcement_key: announcementKey, user_id: userId })
      likeErr = res.error
    }
    if (likeErr) {
      setError(formatSupabaseError(likeErr, 'Erro ao curtir.'))
      await load()
    }
  }

  function likeButton(key: string, postId: string | null, announcementKey: string | null) {
    const like = likes[key] ?? { count: 0, mine: false, names: [] }
    const shown = like.names.slice(0, 3)
    const extra = like.names.length - shown.length
    return (
      <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          className="secondary"
          onClick={() => void toggleLike(key, postId, announcementKey)}
          aria-label={like.mine ? 'Descurtir' : 'Curtir'}
        >
          {like.mine ? '❤️' : '🤍'} {like.count > 0 ? like.count : ''}
        </button>
        {like.names.length > 0 && (
          <span className="muted" style={{ fontSize: 13 }}>
            Curtido por {shown.join(', ')}{extra > 0 ? ` e mais ${extra}` : ''}
          </span>
        )}
      </span>
    )
  }

  async function remove(post: FeedPost) {
    if (!supabase) return
    if (!window.confirm('Apagar este post do feed?')) return
    const { error: delErr } = await supabase.from('feed_posts').delete().eq('id', post.id)
    if (delErr) setError(formatSupabaseError(delErr, 'Erro ao apagar o post.'))
    else await load()
  }

  return (
    <div>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Feed</h2>
        <p className="muted">
          O que está acontecendo na Escuta Autoral: posts da comunidade, álbuns novos, gente
          chegando, notícias da música independente e a agenda de eventos da semana. Tudo aqui é visível para todos
          os usuários.
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={actingProject ? `Postar como ${actingProject.name}...` : 'Compartilhe um lançamento, um show, um bastidor...'}
          maxLength={1000}
          rows={3}
        />
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Link (opcional) — YouTube, Spotify, SoundCloud, Instagram... abre no feed"
          inputMode="url"
        />
        <label className="muted" style={{ display: 'block', marginBottom: 12 }}>
          Foto (opcional):{' '}
          <input
            type="file"
            accept="image/*"
            style={{ width: 'auto' }}
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
          />
        </label>
        {error && <p style={{ color: '#f87171' }}>{error}</p>}
        <button onClick={() => void publish()} disabled={posting}>
          {posting ? 'Postando...' : actingProject ? `Postar como ${actingProject.name}` : 'Postar no feed'}
        </button>
      </section>

      {loading && <p className="muted">Carregando o feed...</p>}
      {!loading && items.length === 0 && (
        <p className="muted">Ainda não há nada no feed. Seja a primeira pessoa a postar!</p>
      )}

      {items.map((item) =>
        item.type === 'announcement' ? (
          <article className="card" key={`a-${item.announcement.created_at}-${item.announcement.title}`}>
            <p style={{ margin: '0 0 6px' }}>
              <span className="badge ok">
                {item.announcement.kind === 'news' ? '📰 Notícia da semana' : '📅 Agenda atualizada'}
              </span>{' '}
              <span className="muted">{timeAgo(item.announcement.created_at)}</span>
            </p>
            <h3 style={{ margin: '6px 0' }}>{item.announcement.title}</h3>
            <p style={{ margin: '6px 0' }}>{item.announcement.body}</p>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 8 }}>
              <a href={item.announcement.link_url}>
                {item.announcement.kind === 'news' ? 'Ler a matéria' : 'Ver a página'}
              </a>
              {item.announcement.id &&
                likeButton(`ann:${item.announcement.id}`, null, item.announcement.id)}
            </div>
          </article>
        ) : (
          <article className="card" key={item.post.id}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <UserChip
                userId={item.post.author_id}
                name={item.post.projectName ?? item.post.author?.display_name ?? 'Usuário'}
                avatarUrl={item.post.author?.avatar_url}
                onViewProfile={onViewProfile}
              />
              <div>
                <span className="muted">· {timeAgo(item.post.created_at)}{item.post.projectName && item.post.author ? ` · postado por ${item.post.author.display_name}` : ''}</span>
                {item.post.kind === 'gallery' && (
                  <div className="muted">compartilhou o álbum “{item.post.albumTitle ?? item.post.body}”</div>
                )}
                {item.post.kind === 'gallery' && item.post.gallery_id && (
                  <div style={{ marginTop: 8 }}>
                    <AlbumLikeButton albumId={item.post.gallery_id} userId={userId} />
                  </div>
                )}
                {item.post.kind === 'user' && (
                  <div className="muted">entrou para a Escuta Autoral. Dê as boas-vindas! 🎧</div>
                )}
                {item.post.kind === 'youtube' && (
                  <div className="muted">adicionou um vídeo do YouTube{item.post.body ? `: “${item.post.body}”` : ''}</div>
                )}
              </div>
            </div>
            {item.post.kind === 'gallery' && item.post.body && item.post.body !== item.post.albumTitle && (
              <p style={{ whiteSpace: 'pre-wrap', margin: '12px 0 6px' }}>{item.post.body}</p>
            )}
            {item.post.kind === 'gallery' && item.post.gallery_id && (item.post.albumTracks?.length ?? 0) > 0 && (
              expandedAlbums.has(item.post.id) ? (
                <div>
                  <AlbumPlayer tracks={item.post.albumTracks ?? []} userId={userId}
                    albumId={item.post.gallery_id} albumTitle={item.post.albumTitle ?? undefined}
                    ownerId={item.post.albumOwnerId ?? undefined} coverPath={item.post.albumCover} />
                  <button type="button" className="secondary"
                    onClick={() => setExpandedAlbums((prev) => { const next = new Set(prev); next.delete(item.post.id); return next })}>
                    ▲ Reduzir álbum
                  </button>
                </div>
              ) : (
                <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <AlbumCoverImage coverPath={item.post.albumCover} title={item.post.albumTitle ?? 'Álbum'} size={64} />
                  <span style={{ flex: 1, minWidth: 140 }}>
                    <strong>💿 {item.post.albumTitle}</strong>
                    <span className="muted" style={{ display: 'block' }}>
                      {item.post.albumTracks?.length} faixa{(item.post.albumTracks?.length ?? 0) === 1 ? '' : 's'}
                    </span>
                  </span>
                  <button type="button" className="secondary"
                    onClick={() => playInMiniPlayer({
                      albumTitle: item.post.albumTitle ?? 'Álbum',
                      coverPath: item.post.albumCover,
                      tracks: item.post.albumTracks ?? [],
                    })}>
                    ▶ Ouvir
                  </button>
                  <button type="button"
                    onClick={() => setExpandedAlbums((prev) => new Set(prev).add(item.post.id))}>
                    ▼ Expandir
                  </button>
                </div>
              )
            )}
            {item.post.kind === 'post' && item.post.body && (
              <p style={{ whiteSpace: 'pre-wrap', margin: '12px 0 6px' }}>{item.post.body}</p>
            )}
            {item.post.image_url && (
              <img
                src={resolveImageUrl('album-tracks', item.post.image_url) ?? ''}
                alt="Foto do post"
                style={{ width: '100%', borderRadius: 12, marginTop: 10, display: 'block' }}
              />
            )}
            {item.post.kind === 'youtube' && item.post.link_url && youtubeIdFromUrl(item.post.link_url) && (
              <YoutubeEmbed youtubeId={youtubeIdFromUrl(item.post.link_url)!} title={item.post.body} />
            )}
            {item.post.kind !== 'youtube' && item.post.link_url && <LinkEmbed url={item.post.link_url} />}
            {item.post.kind !== 'youtube' && item.post.link_url && !canEmbed(item.post.link_url) && (
              <p style={{ margin: '10px 0 0', wordBreak: 'break-all' }}>
                <a href={item.post.link_url} target="_blank" rel="noopener noreferrer">
                  {item.post.link_url}
                </a>
              </p>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              {likeButton(`post:${item.post.id}`, item.post.id, null)}
              {item.post.author_id && item.post.author_id !== userId && (
                <button className="secondary" onClick={() => onViewProfile(item.post.author_id!)}>
                  Ver perfil
                </button>
              )}
              {(item.post.author_id === userId || isAdmin) && (item.post.kind === 'post' || item.post.kind === 'youtube') && (
                <button className="danger" onClick={() => void remove(item.post)}>
                  Apagar
                </button>
              )}
            </div>
          </article>
        ),
      )}
    </div>
  )
}
