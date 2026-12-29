import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const MAX_INPUT_BYTES = 18 * 1024 * 1024
const MAX_OUTPUT_BYTES = 30 * 1024 * 1024
const MAX_DURATION_SECONDS = 600

export interface VideoFile {
  type: string
  size: number
  arrayBuffer(): Promise<ArrayBuffer>
}

export interface EditedVideo {
  mimeType: 'video/mp4'
  base64: string
  filename: string
  operation: 'trim' | 'transcode' | 'mute' | 'speed'
}

export function validateVideoUpload(file: Pick<VideoFile, 'type' | 'size'>): boolean {
  return ['video/mp4', 'video/mpeg', 'video/quicktime', 'video/webm'].includes(file.type) &&
    Number.isInteger(file.size) && file.size > 0 && file.size <= MAX_INPUT_BYTES
}

export function validateVideoEdit(input: unknown): input is {
  operation: 'trim' | 'transcode' | 'mute' | 'speed'
  startSeconds?: number
  durationSeconds?: number
  speedFactor?: number
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const value = input as Record<string, unknown>
  if (Object.keys(value).some(key => !['operation', 'startSeconds', 'durationSeconds', 'speedFactor'].includes(key))) return false
  if (!['trim', 'transcode', 'mute', 'speed'].includes(String(value.operation))) return false
  if (value.operation === 'trim') {
    return typeof value.startSeconds === 'number' &&
      Number.isFinite(value.startSeconds) && value.startSeconds >= 0 &&
      typeof value.durationSeconds === 'number' &&
      Number.isFinite(value.durationSeconds) && value.durationSeconds > 0 &&
      value.durationSeconds <= MAX_DURATION_SECONDS &&
      value.startSeconds + value.durationSeconds <= MAX_DURATION_SECONDS &&
      value.speedFactor === undefined
  }
  if (value.operation === 'speed') {
    return value.startSeconds === undefined && value.durationSeconds === undefined &&
      typeof value.speedFactor === 'number' && Number.isFinite(value.speedFactor) &&
      value.speedFactor >= 0.5 && value.speedFactor <= 2
  }
  return value.startSeconds === undefined && value.durationSeconds === undefined &&
    value.speedFactor === undefined
}

async function runFfmpeg(args: string[], timeoutMs = 120000, signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason instanceof Error ? signal.reason : new Error('Edição de vídeo cancelada.')); return }
    const child = spawn(process.env.FFMPEG_PATH?.trim() || 'ffmpeg', args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe']
    })
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(new Error('A edição excedeu o tempo limite de dois minutos.'))
    }, timeoutMs)
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve()
    }
    const onAbort = () => {
      try { child.kill('SIGKILL') } catch {}
      finish(signal?.reason instanceof Error ? signal.reason : new Error('Edição de vídeo cancelada.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()
    child.stderr?.on('data', chunk => {
      stderr = (stderr + String(chunk)).slice(-4000)
    })
    child.once('error', error => finish(new Error(
      error.message.includes('ENOENT')
        ? 'FFmpeg não está instalado ou FFMPEG_PATH não está configurado.'
        : 'Não foi possível iniciar o FFmpeg.'
    )))
    child.once('close', code => {
      if (code === 0) finish()
      else finish(new Error(`FFmpeg falhou (código ${String(code)}): ${stderr.slice(-1000)}`))
    })
  })
}

export async function editVideo(
  file: VideoFile,
  edit: unknown,
  runFfmpegImpl: (args: string[], timeoutMs?: number, signal?: AbortSignal) => Promise<void> = runFfmpeg,
  signal?: AbortSignal
): Promise<EditedVideo> {
  throwIfAborted(signal)
  if (!validateVideoUpload(file)) {
    throw new Error('Envie MP4, MPEG, MOV ou WebM com até 18 MB.')
  }
  if (!validateVideoEdit(edit)) {
    throw new Error('Edição inválida. Use trim, transcode, mute ou speed com parâmetros válidos.')
  }

  const directory = await mkdtemp(join(tmpdir(), 'vivant-video-'))
  const inputPath = join(directory, `input-${randomUUID()}.bin`)
  const outputPath = join(directory, 'edited.mp4')
  try {
    throwIfAborted(signal)
    const bytes = Buffer.from(await file.arrayBuffer())
    if (bytes.length !== file.size || bytes.length > MAX_INPUT_BYTES) {
      throw new Error('O arquivo enviado não corresponde ao tamanho declarado.')
    }
    await writeFile(inputPath, bytes, { flag: 'wx', mode: 0o600 })
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y']
    if (edit.operation === 'trim') {
      args.push('-ss', String(edit.startSeconds), '-i', inputPath,
        '-t', String(edit.durationSeconds))
    } else {
      args.push('-i', inputPath)
    }
    args.push('-map', '0:v:0')
    if (edit.operation !== 'mute') args.push('-map', '0:a?')
    if (edit.operation === 'speed') {
      args.push('-filter:v', `setpts=PTS/${edit.speedFactor}`,
        '-filter:a', `atempo=${edit.speedFactor}`)
    }
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23')
    if (edit.operation !== 'mute') args.push('-c:a', 'aac')
    args.push('-movflags', '+faststart', '-f', 'mp4', outputPath)
    await runFfmpegImpl(args, undefined, signal)
    const outputStat = await stat(outputPath)
    if (!outputStat.size || outputStat.size > MAX_OUTPUT_BYTES) {
      throw new Error('O vídeo exportado está vazio ou excede 30 MB.')
    }
    const output = await readFile(outputPath)
    if (!output.length || output.length > MAX_OUTPUT_BYTES) {
      throw new Error('O vídeo exportado está vazio ou excede 30 MB.')
    }
    return {
      mimeType: 'video/mp4',
      base64: output.toString('base64'),
      filename: 'vivant-video-editado.mp4',
      operation: edit.operation
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

export interface GeneratedVideo {
  mimeType: 'video/mp4'
  base64: string
  filename: string
  provider: 'replicate'
  model: string
}

function withRequestTimeout(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new Error('Geração de vídeo cancelada.')
  }
}

async function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal)
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    const onAbort = () => {
      cleanup()
      reject(signal?.reason instanceof Error
        ? signal.reason
        : new Error('Geração de vídeo cancelada.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()
  })
}

export async function generateVideo(
  prompt: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<GeneratedVideo> {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
    throw new Error('Descreva o vídeo em até 4000 caracteres.')
  }
  throwIfAborted(signal)
  const token = process.env.REPLICATE_API_TOKEN?.trim()
  const model = process.env.REPLICATE_VIDEO_MODEL?.trim()
  if (!token || !model) {
    throw new Error('Configure REPLICATE_API_TOKEN e REPLICATE_VIDEO_MODEL para geração de vídeos.')
  }
  if (!/^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(model)) {
    throw new Error('REPLICATE_VIDEO_MODEL deve usar o formato proprietário/modelo.')
  }

  const create = await fetchImpl(`https://api.replicate.com/v1/models/${model}/predictions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'wait=0'
    },
    body: JSON.stringify({ input: { prompt: prompt.trim() } }),
    signal: withRequestTimeout(signal, 70000)
  })
  const raw = await create.text()
  let prediction: Record<string, unknown>
  try { prediction = JSON.parse(raw) as Record<string, unknown> } catch {
    throw new Error('O provedor de vídeo retornou uma resposta inválida.')
  }
  if (!create.ok) throw new Error(`Falha no provedor de vídeo (HTTP ${create.status}).`)

  const urls = prediction.urls as Record<string, unknown> | undefined
  const getUrl = urls?.get
  const cancelCandidate = urls?.cancel
  const cancelUrl = typeof cancelCandidate === 'string' &&
    cancelCandidate.startsWith('https://api.replicate.com/')
      ? cancelCandidate : null
  if (typeof getUrl !== 'string' || !getUrl.startsWith('https://api.replicate.com/')) {
    throw new Error('O provedor não retornou uma URL de acompanhamento válida.')
  }

  try {
    let current = prediction
    const deadline = Date.now() + 8 * 60 * 1000
    while (current.status === 'starting' || current.status === 'processing') {
      throwIfAborted(signal)
      if (Date.now() >= deadline) throw new Error('A geração de vídeo excedeu oito minutos.')
      await abortableDelay(3000, signal)
      const poll = await fetchImpl(getUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal: withRequestTimeout(signal, 30000)
      })
      const pollRaw = await poll.text()
      try { current = JSON.parse(pollRaw) as Record<string, unknown> } catch {
        throw new Error('Resposta inválida ao consultar a geração de vídeo.')
      }
      if (!poll.ok) throw new Error(`Falha ao consultar geração de vídeo (HTTP ${poll.status}).`)
    }
    throwIfAborted(signal)
    if (current.status !== 'succeeded') {
      throw new Error(typeof current.error === 'string'
        ? current.error.slice(0, 500) : 'O provedor não conseguiu gerar o vídeo.')
    }
    const output = Array.isArray(current.output) ? current.output[0] : current.output
    if (typeof output !== 'string') {
      throw new Error('O provedor não retornou um vídeo em URL válida.')
    }
    let outputUrl: URL
    try { outputUrl = new URL(output) } catch {
      throw new Error('O provedor retornou uma URL de vídeo inválida.')
    }
    if (outputUrl.protocol !== 'https:' ||
        !(outputUrl.hostname === 'replicate.delivery' || outputUrl.hostname.endsWith('.replicate.delivery'))) {
      throw new Error('O provedor retornou um domínio de vídeo não permitido.')
    }
    const video = await fetchImpl(outputUrl.toString(), {
      signal: withRequestTimeout(signal, 120000)
    })
    if (!video.ok) throw new Error('Não foi possível baixar o vídeo gerado.')
    const contentType = video.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (contentType && contentType !== 'video/mp4' && contentType !== 'application/octet-stream') {
      throw new Error('O provedor retornou um arquivo que não é vídeo MP4.')
    }
    const declaredLength = Number(video.headers.get('content-length') || 0)
    if (declaredLength > MAX_OUTPUT_BYTES) {
      throw new Error('O vídeo gerado excede 30 MB.')
    }
    if (!video.body) throw new Error('O provedor retornou um arquivo vazio.')
    const reader = video.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    while (true) {
      throwIfAborted(signal)
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_OUTPUT_BYTES) {
        await reader.cancel()
        throw new Error('O vídeo gerado excede 30 MB.')
      }
      chunks.push(value)
    }
    const bytes = Buffer.concat(chunks.map(chunk => Buffer.from(chunk)))
    if (!bytes.length) throw new Error('O vídeo gerado está vazio.')
    return {
      mimeType: 'video/mp4',
      base64: bytes.toString('base64'),
      filename: 'vivant-video-gerado.mp4',
      provider: 'replicate',
      model
    }
  } catch (error) {
    if (signal?.aborted && cancelUrl) {
      try {
        await fetchImpl(cancelUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(10000)
        })
      } catch {
        // Cancellation is best-effort; the provider may already have finished.
      }
    }
    throw error
  }
}


export async function addAudioToVideo(
  videoFile: VideoFile,
  audioFile: VideoFile,
  runFfmpegImpl: (args: string[], timeoutMs?: number, signal?: AbortSignal) => Promise<void> = runFfmpeg,
  signal?: AbortSignal
): Promise<EditedVideo> {
  throwIfAborted(signal)
  if (!validateVideoUpload(videoFile)) {
    throw new Error('Envie MP4, MPEG, MOV ou WebM com até 18 MB.')
  }
  if (!['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/webm', 'audio/flac'].includes(audioFile.type) ||
      !Number.isInteger(audioFile.size) || audioFile.size <= 0 || audioFile.size > 20 * 1024 * 1024) {
    throw new Error('Envie MP3, WAV, M4A, AAC, OGG, WebM ou FLAC com até 20 MB.')
  }
  const directory = await mkdtemp(join(tmpdir(), 'vivant-video-audio-'))
  const videoPath = join(directory, `video-${randomUUID()}.bin`)
  const audioPath = join(directory, `audio-${randomUUID()}.bin`)
  const outputPath = join(directory, 'video-with-audio.mp4')
  try {
    throwIfAborted(signal)
    const [videoBytes, audioBytes] = await Promise.all([
      videoFile.arrayBuffer().then(value => Buffer.from(value)),
      audioFile.arrayBuffer().then(value => Buffer.from(value))
    ])
    if (videoBytes.length !== videoFile.size || audioBytes.length !== audioFile.size) {
      throw new Error('Um dos arquivos não corresponde ao tamanho declarado.')
    }
    await Promise.all([
      writeFile(videoPath, videoBytes, { flag: 'wx', mode: 0o600 }),
      writeFile(audioPath, audioBytes, { flag: 'wx', mode: 0o600 })
    ])
    const args = [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
      '-i', videoPath, '-i', audioPath,
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-shortest',
      '-movflags', '+faststart', '-f', 'mp4', outputPath
    ]
    await runFfmpegImpl(args, undefined, signal)
    const outputStat = await stat(outputPath)
    if (!outputStat.size || outputStat.size > MAX_OUTPUT_BYTES) {
      throw new Error('O vídeo com narração está vazio ou excede 30 MB.')
    }
    const output = await readFile(outputPath)
    return {
      mimeType: 'video/mp4',
      base64: output.toString('base64'),
      filename: 'vivant-video-com-narracao.mp4',
      operation: 'transcode'
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
