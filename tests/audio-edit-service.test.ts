import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { editAudio, validateAudioEdit } from '../src/media/audio-edit.js'

test('audio edit accepts only supported operations and bounded parameters', () => {
  assert.equal(validateAudioEdit({ operation: 'convert' }), true)
  assert.equal(validateAudioEdit({ operation: 'denoise' }), true)
  assert.equal(validateAudioEdit({ operation: 'normalize' }), true)
  assert.equal(validateAudioEdit({ operation: 'trim', startSeconds: 1, durationSeconds: 10 }), true)
  assert.equal(validateAudioEdit({ operation: 'speed', speedFactor: 1.5 }), true)
  assert.equal(validateAudioEdit({ operation: 'speed', speedFactor: 3 }), false)
  assert.equal(validateAudioEdit({ operation: 'trim', startSeconds: -1, durationSeconds: 10 }), false)
  assert.equal(validateAudioEdit({ operation: 'normalize', extra: true }), false)
})

test('audio editing builds fixed FFmpeg arguments and returns WAV output', async () => {
  const file = {
    type: 'audio/mpeg',
    size: 4,
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
  }
  let args: string[] = []
  const result = await editAudio(file, { operation: 'denoise' }, async received => {
    args = received
    await writeFile(received[received.length - 1], Buffer.from([1, 2, 3, 4]))
  })
  assert.ok(args.includes('-af'))
  assert.ok(args.includes('afftdn=nf=-25'))
  assert.ok(args.includes('-ar'))
  assert.ok(args.includes('24000'))
  assert.equal(result.mimeType, 'audio/wav')
  assert.equal(Buffer.from(result.base64, 'base64').length, 4)
})

test('audio editing applies loudness normalization and bounded speed filters', async () => {
  const file = { type: 'audio/wav', size: 1, arrayBuffer: async () => new Uint8Array([1]).buffer }
  let normalizeArgs: string[] = []
  await editAudio(file, { operation: 'normalize' }, async args => {
    normalizeArgs = args
    await writeFile(args[args.length - 1], Buffer.from([1]))
  })
  assert.ok(normalizeArgs.includes('loudnorm=I=-16:TP=-1.5:LRA=11'))
  let speedArgs: string[] = []
  await editAudio(file, { operation: 'speed', speedFactor: 1.5 }, async args => {
    speedArgs = args
    await writeFile(args[args.length - 1], Buffer.from([1]))
  })
  assert.ok(speedArgs.includes('atempo=1.5'))
})

test('audio editing rejects unsupported files before running FFmpeg', async () => {
  const file = { type: 'application/pdf', size: 1, arrayBuffer: async () => new Uint8Array([1]).buffer }
  await assert.rejects(editAudio(file, { operation: 'convert' }, async () => {
    throw new Error('FFmpeg must not run')
  }), /Envie MP3/)
})


test('audio editing forwards cancellation to the FFmpeg process runner', async () => {
  const file = {
    type: 'audio/wav',
    size: 1,
    arrayBuffer: async () => new Uint8Array([1]).buffer
  }
  const controller = new AbortController()
  let receivedSignal: AbortSignal | undefined
  let markStarted!: () => void
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const pending = editAudio(file, { operation: 'convert' }, async (_args, _timeout, signal) => {
    receivedSignal = signal
    markStarted()
    return await new Promise<void>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(
        signal.reason instanceof Error ? signal.reason : new Error('cancelled')
      ), { once: true })
    })
  }, controller.signal)

  await started
  assert.ok(receivedSignal)
  controller.abort(new Error('edição de áudio cancelada'))
  await assert.rejects(pending, /edição de áudio cancelada/)
})
