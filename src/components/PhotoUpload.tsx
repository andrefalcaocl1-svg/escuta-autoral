import { useState } from 'react'
import { AUDIO_MAX_BYTES, detectMediaType, getAudioDuration, isAudioFile, supabase } from '../lib/supabase'
import { convertToMp3 } from '../lib/convertAudio'
import type { Gallery } from '../lib/types'

/**
 * Adicionar músicas (faixas de áudio) ao álbum do próprio usuário.
 * Dá para escolher VÁRIAS de uma vez — o álbum todo — e elas sobem em
 * sequência, na ordem dos nomes dos arquivos (01, 02, 03...). Com uma
 * música só, o campo "Nome da música" vale; com várias, o nome de cada
 * uma vem do nome do arquivo.
 * Usado em Meus Álbuns e no álbum aberto dentro da comunidade.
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
  const [info, setInfo] = useState('')
  const [uploading, setUploading] = useState(false)

  async function uploadOne(file: File, nameOverride: string) {
    if (!supabase) throw new Error('Supabase não configurado.')
    const media_type = detectMediaType(file)
    const duration_seconds = await getAudioDuration(file)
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
      caption: nameOverride || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim(),
      media_type,
      duration_seconds,
    })
    if (error) throw error
  }

  async function upload(files: File[]) {
    setError('')
    setInfo('')
    if (files.length === 0) return
    // Ordem do álbum = ordem natural dos nomes (01, 02, ..., 10).
    const ordered = [...files].sort((a, b) =>
      a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' }),
    )
    // Arquivo inválido (ex.: WAV acima de 50 MB) não trava o álbum todo:
    // ele é pulado e avisado no fim, e o resto sobe normalmente.
    const valid: File[] = []
    const skipped: string[] = []
    for (const file of ordered) {
      if (!isAudioFile(file)) {
        skipped.push(`${file.name}: formato não suportado. Envie em MP3, WAV, OGG, M4A, AAC, FLAC ou Opus.`)
      } else valid.push(file)
    }
    if (valid.length === 0) {
      setError(skipped.join(' '))
      return
    }
    // O navegador às vezes preenche o campo do nome da música com o e-mail
    // (autofill ignora autoComplete="off"): se for um e-mail, ignora —
    // e-mail nunca vira nome de música. O nome digitado só vale quando
    // sobe uma música só; com várias, cada nome vem do arquivo.
    const cleanCaption = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(caption.trim()) ? '' : caption.trim()
    setUploading(true)
    let done = 0
    try {
      for (const file of valid) {
        setInfo(
          valid.length > 1
            ? `Enviando ${done + 1} de ${valid.length}: ${file.name}`
            : 'Enviando...',
        )
        // Acima de 50 MB (WAV de master, por exemplo): converte para
        // MP3 aqui no navegador e sobe a versão menor automaticamente.
        let toUpload = file
        if (file.size > AUDIO_MAX_BYTES) {
          setInfo(`Convertendo ${file.name} para MP3 (arquivo grande)...`)
          toUpload = await convertToMp3(file)
          if (toUpload.size > AUDIO_MAX_BYTES) {
            throw new Error('mesmo convertida para MP3, a música passou de 50 MB.')
          }
          setInfo(
            valid.length > 1
              ? `Enviando ${done + 1} de ${valid.length}: ${file.name} (convertida para MP3)`
              : 'Enviando...',
          )
        }
        await uploadOne(toUpload, valid.length === 1 ? cleanCaption : '')
        done += 1
        // Atualiza a lista a cada música, para ele ver o álbum crescendo.
        await onUploaded()
      }
      setCaption('')
      setInfo(
        valid.length > 1
          ? `Pronto: ${valid.length} músicas enviadas para o álbum.`
          : 'Música enviada para o álbum.',
      )
      if (skipped.length > 0) {
        setError(`Não subiu: ${skipped.join(' ')}`)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao enviar o arquivo.'
      setError(
        done > 0
          ? `${done} de ${valid.length} músicas enviadas. Parou em "${valid[done].name}": ${message}`
          : message,
      )
      setInfo('')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="card">
      <label>Adicionar músicas a este álbum</label>
      <input
        type="file"
        multiple
        accept="audio/*,.mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.opus"
        disabled={uploading}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          if (files.length > 0) void upload(files)
          e.target.value = ''
        }}
      />
      <p className="muted">
        Dá para escolher <strong>várias de uma vez</strong> — o álbum todo. Elas sobem na ordem
        dos nomes dos arquivos (01, 02, 03...) e o nome de cada música vem do nome do arquivo.
        MP3, WAV, OGG, M4A, AAC, FLAC ou Opus. WAV grande (acima de 50 MB) é convertido para MP3 automaticamente no envio.
      </p>
      <label>Nome da música (só quando enviar uma de cada vez)</label>
      <input
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="Ex.: O Mar Espumante"
        autoComplete="off"
      />
      {info && <div className="notice">{info}</div>}
      {error && <div className="error">{error}</div>}
    </div>
  )
}
