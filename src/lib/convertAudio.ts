/**
 * Converte um áudio grande (ex.: WAV de master, acima do limite de
 * 50 MB do plano gratuito) para MP3 192 kbps no próprio navegador,
 * antes do envio. Assim o músico pode subir o álbum em WAV sem
 * converter nada na mão — o site guarda a versão MP3, bem menor.
 */
export async function convertToMp3(file: File): Promise<File> {
  const { Mp3Encoder } = await import('@breezystack/lamejs')
  const arrayBuffer = await file.arrayBuffer()
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new AudioCtx()
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer)
    const channels = Math.min(2, audioBuffer.numberOfChannels)
    const encoder = new Mp3Encoder(channels, audioBuffer.sampleRate, 192)
    const left = floatToInt16(audioBuffer.getChannelData(0))
    const right = channels > 1 ? floatToInt16(audioBuffer.getChannelData(1)) : undefined
    const chunks: Uint8Array[] = []
    const blockSize = 1152 * 32
    for (let i = 0; i < left.length; i += blockSize) {
      const leftChunk = left.subarray(i, i + blockSize)
      const rightChunk = right ? right.subarray(i, i + blockSize) : undefined
      const encoded = encoder.encodeBuffer(leftChunk, rightChunk)
      if (encoded.length > 0) chunks.push(new Uint8Array(encoded))
      // Deixa a tela respirar a cada bloco para o progresso aparecer.
      if (i % (blockSize * 16) === 0) await new Promise((r) => setTimeout(r, 0))
    }
    const flushed = encoder.flush()
    if (flushed.length > 0) chunks.push(new Uint8Array(flushed))
    const blob = new Blob(chunks as BlobPart[], { type: 'audio/mpeg' })
    const name = file.name.replace(/\.[^.]+$/, '') + '.mp3'
    return new File([blob], name, { type: 'audio/mpeg' })
  } finally {
    void ctx.close().catch(() => undefined)
  }
}

function floatToInt16(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length)
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i]))
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return output
}
