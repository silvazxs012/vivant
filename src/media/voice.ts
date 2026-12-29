import WebSocket from 'ws'

const MAX_TEXT_LENGTH = 4000
const MAX_AUDIO_BYTES = 20 * 1024 * 1024
const SAMPLE_RATE = 24000
const MODEL = 'gpt-realtime-2.1-mini'
const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'] as const

export type RealtimeVoice = typeof VOICES[number]

export interface GeneratedVoice {
  mimeType: 'audio/wav'
  base64: string
  filename: string
  model: string
  voice: RealtimeVoice
  transcript: string
}

interface SocketLike {
  on(event: 'open', listener: () => void): this
  on(event: 'message', listener: (data: Buffer | string) => void): this
  on(event: 'error', listener: (error: Error) => void): this
  on(event: 'close', listener: (code: number, reason: Buffer) => void): this
  send(data: string): void
  close(): void
}

export type VoiceSocketFactory = (url: string, options: {
  headers: Record<string, string>
  handshakeTimeout: number
  maxPayload: number
  perMessageDeflate: false
}) => SocketLike

const defaultSocketFactory: VoiceSocketFactory = (url, options) =>
  new WebSocket(url, options) as unknown as SocketLike

export function validateVoiceRequest(input: unknown): input is {
  text: string
  voice?: RealtimeVoice
  style?: string
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const value = input as Record<string, unknown>
  if (Object.keys(value).some(key => !['text', 'voice', 'style'].includes(key))) return false
  if (typeof value.text !== 'string' || !value.text.trim() ||
      value.text.length > MAX_TEXT_LENGTH) return false
  if (value.voice !== undefined &&
      (typeof value.voice !== 'string' || !VOICES.includes(value.voice as RealtimeVoice))) return false
  if (value.style !== undefined &&
      (typeof value.style !== 'string' || value.style.length > 400)) return false
  return true
}

function makeWav(pcm: Buffer): Buffer {
  if (!pcm.length || pcm.length > MAX_AUDIO_BYTES || pcm.length % 2 !== 0) {
    throw new Error('O áudio gerado está vazio ou excede 20 MB.')
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(SAMPLE_RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

export async function generateVoice(
  input: unknown,
  socketFactory: VoiceSocketFactory = defaultSocketFactory,
  signal?: AbortSignal
): Promise<GeneratedVoice> {
  if (!validateVoiceRequest(input)) {
    throw new Error('Informe texto de até 4.000 caracteres, uma voz válida e estilo de até 400 caracteres.')
  }
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Geração de voz cancelada.')
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error('Configure OPENAI_API_KEY para geração de voz.')
  const voice = input.voice || 'marin'
  const style = input.style?.trim()
  const instructions = [
    'Leia em voz alta o texto fornecido, sem acrescentar comentários, introduções ou conclusões.',
    'Preserve as palavras, números e pontuação do texto. Fale em português brasileiro, com dicção natural e clara.',
    style ? `Direção de voz solicitada: ${style}` : ''
  ].filter(Boolean).join(' ')

  return await new Promise<GeneratedVoice>((resolve, reject) => {
    const socket = socketFactory(
      `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(MODEL)}`,
      {
        headers: { Authorization: `Bearer ${apiKey}` },
        handshakeTimeout: 15000,
        maxPayload: 2 * 1024 * 1024,
        perMessageDeflate: false
      }
    )
    const chunks: Buffer[] = []
    let totalBytes = 0
    let transcript = ''
    let sessionConfigured = false
    let responseStarted = false
    let settled = false
    let abortListener: (() => void) | undefined
    const timer = setTimeout(() => finish(new Error('A geração de voz excedeu 90 segundos.')), 90000)

    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (abortListener) signal?.removeEventListener('abort', abortListener)
      try { socket.close() } catch {}
      if (error) {
        reject(error)
        return
      }
      try {
        const pcm = Buffer.concat(chunks, totalBytes)
        const wav = makeWav(pcm)
        resolve({
          mimeType: 'audio/wav',
          base64: wav.toString('base64'),
          filename: 'vivant-narracao.wav',
          model: MODEL,
          voice,
          transcript
        })
      } catch (failure) {
        reject(failure instanceof Error ? failure : new Error('Não foi possível montar o áudio WAV.'))
      }
    }

    abortListener = () => finish(
      signal?.reason instanceof Error ? signal.reason : new Error('Geração de voz cancelada.')
    )
    signal?.addEventListener('abort', abortListener, { once: true })
    if (signal?.aborted) abortListener()

    socket.on('open', () => {
      // The Realtime server sends session.created before client configuration.
    })
    socket.on('message', raw => {
      if (settled) return
      let event: Record<string, unknown>
      try {
        event = JSON.parse(String(raw)) as Record<string, unknown>
      } catch {
        finish(new Error('O Realtime API retornou um evento inválido.'))
        return
      }
      if (event.type === 'error') {
        const error = event.error as Record<string, unknown> | undefined
        finish(new Error(typeof error?.message === 'string'
          ? error.message.slice(0, 500) : 'O provedor Realtime retornou um erro.'))
        return
      }
      if (event.type === 'session.created' && !sessionConfigured) {
        sessionConfigured = true
        socket.send(JSON.stringify({
          type: 'session.update',
          session: {
            type: 'realtime',
            model: MODEL,
            instructions,
            output_modalities: ['audio'],
            audio: {
              output: {
                format: { type: 'audio/pcm', rate: SAMPLE_RATE },
                voice
              }
            }
          }
        }))
        return
      }
      if (event.type === 'session.updated' && sessionConfigured && !responseStarted) {
        responseStarted = true
        socket.send(JSON.stringify({
          type: 'conversation.item.create',
          item: {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: input.text.trim() }]
          }
        }))
        socket.send(JSON.stringify({
          type: 'response.create',
          response: { output_modalities: ['audio'] }
        }))
        return
      }
      if (event.type === 'response.output_audio.delta') {
        if (typeof event.delta !== 'string') {
          finish(new Error('O provedor enviou um bloco de áudio inválido.'))
          return
        }
        const chunk = Buffer.from(event.delta, 'base64')
        totalBytes += chunk.length
        if (totalBytes > MAX_AUDIO_BYTES) {
          finish(new Error('O áudio gerado excede 20 MB.'))
          return
        }
        chunks.push(chunk)
        return
      }
      if (event.type === 'response.output_audio_transcript.done' &&
          typeof event.transcript === 'string') {
        transcript = event.transcript.slice(0, MAX_TEXT_LENGTH)
        return
      }
      if (event.type === 'response.done') {
        const response = event.response as Record<string, unknown> | undefined
        if (response?.status !== 'completed') {
          finish(new Error('A geração de voz não foi concluída pelo provedor.'))
        } else {
          finish()
        }
      }
    })
    socket.on('error', error => finish(new Error(
      error.message.includes('401') || error.message.toLowerCase().includes('unauthorized')
        ? 'A chave OPENAI_API_KEY foi recusada pelo provedor.'
        : 'Não foi possível conectar ao provedor de voz.'
    )))
    socket.on('close', (code, reason) => {
      if (!settled) finish(new Error(
        `A conexão de voz foi encerrada antes da conclusão (código ${code}${reason.length ? ').' : ').'}`
      ))
    })
  })
}
