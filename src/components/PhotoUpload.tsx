import { useState } from 'react'
import { detectMediaType, getAudioDuration, supabase, validateAlbumFile } from '../lib/supabase'
import type { Gallery } from '../lib/types'

/**
 * Adicionar uma música (faixa de áudio) ao álbum do próprio usuário.
 * Usado em Meus Álbuns, no álbum aberto dentro da comunidade e nos
 * Pedidos — onde quer que o dono abra o próprio álbum.
 */
export default function PhotoUpload({
  gallery,
  onUploaded,
}: {
  gallery: Gallery
  onUploaded: () => void | Promise<void>
}) {
  const [caption, setCaption] = useState('')
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)

  async function upload(file: File) {
    setError('')
    const validationError = validateAlbumFile(file)
    if (validationError) {
      setError(validationError)
      return
    }
    setUploading(true)
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      const media_type = detectMediaType(file)
      const duration_seconds = await getAudioDuration(file)
      // O navegador às vezes preenche o campo da nome da música com o e-mail
      // (autofill ignora autoComplete="off"): se a legenda for um e-mail,
      // ignora e salva sem legenda — e-mail nunca vira nome de música.
      const cleanCaption = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(caption.trim()) ? '' : caption.trim()
      // O Storage do Supabase rejeita chaves com acentos (ex.: "calçadão")
      // com "Invalid key": normaliza o nome do arquivo antes de montar o
      // caminho — tira acentos e troca qualquer caractere fora de
      // [A-Za-z0-9._-] por hífen.
      const safeName = file.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '') || 'arquivo'
      const path = `${gallery.owner_id}/${gallery.id}/${crypto.randomUUID()}-${safeName}`
      const { error: upErr } = await supabase.storage.from('album-tracks').upload(path, file)
      if (upErr) throw upErr
      const { error } = await supabase.from('photos').insert({
        gallery_id: gallery.id,
        owner_id: gallery.owner_id,
        storage_path: path,
        caption: cleanCaption || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim(),
        media_type,
        duration_seconds,
      })
      if (error) throw error
      setCaption('')
      await onUploaded()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar o arquivo.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="card">
      <label>Adicionar música a este álbum</label>
      <input
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.opus"
        disabled={uploading}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = '' }}
      />
      <p className="muted">
        {uploading ? 'Enviando...' : 'MP3, WAV, OGG, M4A, AAC, FLAC ou Opus, até 50 MB por música.'}
      </p>
      <label>Nome da música</label>
      <input
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="Ex.: O Mar Espumante"
        autoComplete="off"
      />
      {error && <div className="error">{error}</div>}
    </div>
  )
}
