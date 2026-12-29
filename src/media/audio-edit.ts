import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { validateMediaFile } from './service.js'

const MAX_INPUT_BYTES = 20 * 1024 * 1024
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024
const MAX_DURATION_SECONDS = 600

export interface AudioFile {
  type: string
  size: number
  arrayBuffer(): Promise<ArrayBuffer>
}

export interface EditedAudio {
  mimeType: 'audio/wav'
  base64: string
  filename: string
  operation: 'trim' | 'denoise' | 'normalize' | 'speed' | 'convert'
}

export function validateAudioEdit(input: unknown): input is {
  operation: 'trim' | 'denoise' | 'normalize' | 'speed' | 'convert'
  startSeconds?: number
  durationSeconds?: number
  speedFactor?: number
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const value = input as Record<string, unknown>
  if (Object.keys(value).some(key =>
    !['operation', 'startSeconds', 'durationSeconds', 'speedFactor'].includes(key)
  )) return false
  if (!['trim', 'denoise', 'normalize', 'speed', 'convert'].includes(String(value.operation))) return false
  if (value.operation === 'trim') {
    return typeof value.startSeconds === 'number' && Number.isFinite(value.startSeconds) &&
      value.startSeconds >= 0 && typeof value.durationSeconds === 'number' &&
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

async function runAudioFfmpeg(args: string[], timeoutMs = 120000, signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason instanceof Error ? signal.reason : new Error('Edição de áudio cancelada.')); return }
    const child = spawn(process.env.FFMPEG_PATH?.trim() || 'ffmpeg', args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe']
    })
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(new Error('O processamento do áudio excedeu dois minutos.'))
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
      finish(signal?.reason instanceof Error ? signal.reason : new Error('Edição de áudio cancelada.'))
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
      else finish(new Error(`FFmpeg falhou ao processar áudio (código ${String(code)}): ${stderr.slice(-1000)}`))
    })
  })
}

export async function editAudio(
  file: AudioFile,
  edit: unknown,
  runFfmpegImpl: (args: string[], timeoutMs?: number, signal?: AbortSignal) => Promise<void> = runAudioFfmpeg,
  signal?: AbortSignal
): Promise<EditedAudio> {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Edição de áudio cancelada.')
  if (!validateMediaFile(file, 'audio')) {
    throw new Error('Envie MP3, WAV, M4A, AAC, OGG, WebM ou FLAC com até 20 MB.')
  }
  if (!validateAudioEdit(edit)) {
    throw new Error('Edição inválida. Use trim, denoise, normalize, speed ou convert.')
  }
  const directory = await mkdtemp(join(tmpdir(), 'vivant-audio-'))
  const inputPath = join(directory, `input-${randomUUID()}.bin`)
  const outputPath = join(directory, 'processed.wav')
  try {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Edição de áudio cancelada.')
    const bytes = Buffer.from(await file.arrayBuffer())
    if (bytes.length !== file.size || bytes.length > MAX_INPUT_BYTES) {
      throw new Error('O arquivo de áudio não corresponde ao tamanho declarado.')
    }
    await writeFile(inputPath, bytes, { flag: 'wx', mode: 0o600 })
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y']
    if (edit.operation === 'trim') {
      args.push('-ss', String(edit.startSeconds), '-i', inputPath,
        '-t', String(edit.durationSeconds))
    } else {
      args.push('-i', inputPath)
    }
    args.push('-map', '0:a:0', '-vn')
    if (edit.operation === 'denoise') args.push('-af', 'afftdn=nf=-25')
    if (edit.operation === 'normalize') args.push('-af', 'loudnorm=I=-16:TP=-1.5:LRA=11')
    if (edit.operation === 'speed') args.push('-af', `atempo=${edit.speedFactor}`)
    args.push('-c:a', 'pcm_s16le', '-ar', '24000', '-ac', '1', '-f', 'wav', outputPath)
    await runFfmpegImpl(args, undefined, signal)
    const outputStat = await stat(outputPath)
    if (!outputStat.size || outputStat.size > MAX_OUTPUT_BYTES) {
      throw new Error('O áudio exportado está vazio ou excede 20 MB.')
    }
    const output = await readFile(outputPath)
    if (!output.length || output.length > MAX_OUTPUT_BYTES) {
      throw new Error('O áudio exportado está vazio ou excede 20 MB.')
    }
    return {
      mimeType: 'audio/wav',
      base64: output.toString('base64'),
      filename: 'vivant-audio-editado.wav',
      operation: edit.operation
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
