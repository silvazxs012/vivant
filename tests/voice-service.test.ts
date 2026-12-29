import test from 'node:test'
import assert from 'node:assert/strict'
import { generateVoice, validateVoiceRequest, type VoiceSocketFactory } from '../src/media/voice.js'

function fakeSocketFactory(eventsToEmit: Array<Record<string, unknown>>): VoiceSocketFactory {
  return (() => {
    const handlers = new Map<string, Array<(...args: never[]) => void>>()
    const emit = (event: string, ...args: never[]) => {
      for (const handler of handlers.get(event) || []) handler(...args)
    }
    const socket = {
      on(event: string, handler: (...args: never[]) => void) {
        handlers.set(event, [...(handlers.get(event) || []), handler])
        return socket
      },
      send(raw: string) {
        const message = JSON.parse(raw) as { type: string }
        if (message.type === 'session.update') {
          queueMicrotask(() => emit('message', Buffer.from(JSON.stringify({ type: 'session.updated' })) as never))
        }
        if (message.type === 'response.create') {
          queueMicrotask(() => {
            for (const item of eventsToEmit) emit('message', Buffer.from(JSON.stringify(item)) as never)
          })
        }
      },
      close() {}
    }
    queueMicrotask(() => {
      emit('open')
      emit('message', Buffer.from(JSON.stringify({ type: 'session.created' })) as never)
    })
    return socket
  }) as VoiceSocketFactory
}

test('voice request validates text, supported realtime voices and style bounds', () => {
  assert.equal(validateVoiceRequest({ text: 'Olá', voice: 'marin', style: 'natural' }), true)
  assert.equal(validateVoiceRequest({ text: 'Olá', voice: 'unknown' }), false)
  assert.equal(validateVoiceRequest({ text: 'x'.repeat(4001) }), false)
  assert.equal(validateVoiceRequest({ text: 'Olá', extra: true }), false)
})

test('generates WAV audio through the Realtime event flow', async () => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'realtime-voice-test-api-key'
  try {
    const result = await generateVoice({ text: 'Olá, este é um teste.', voice: 'marin' },
      fakeSocketFactory([
        { type: 'response.output_audio.delta', delta: Buffer.from([1, 2, 3, 4]).toString('base64') },
        { type: 'response.output_audio_transcript.done', transcript: 'Olá, este é um teste.' },
        { type: 'response.done', response: { status: 'completed' } }
      ]))
    const wav = Buffer.from(result.base64, 'base64')
    assert.equal(result.mimeType, 'audio/wav')
    assert.equal(result.model, 'gpt-realtime-2.1-mini')
    assert.equal(result.voice, 'marin')
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.toString('ascii', 8, 12), 'WAVE')
    assert.equal(wav.readUInt32LE(24), 24000)
    assert.equal(wav.readUInt32LE(40), 4)
    assert.equal(wav.subarray(44).toString('hex'), '01020304')
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previous
  }
})

test('voice generation rejects provider errors and missing credentials', async () => {
  const previous = process.env.OPENAI_API_KEY
  delete process.env.OPENAI_API_KEY
  try {
    await assert.rejects(generateVoice({ text: 'Olá' }, fakeSocketFactory([])), /Configure OPENAI_API_KEY/)
  } finally {
    if (previous !== undefined) process.env.OPENAI_API_KEY = previous
  }
})


test('cancels an active realtime voice session and closes its websocket', async () => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'realtime-voice-cancellation-test-key'
  const controller = new AbortController()
  let closed = false
  const factory: VoiceSocketFactory = () => {
    const handlers = new Map<string, Array<(...args: never[]) => void>>()
    const emit = (event: string, ...args: never[]) => {
      for (const handler of handlers.get(event) || []) handler(...args)
    }
    const socket = {
      on(event: string, handler: (...args: never[]) => void) {
        handlers.set(event, [...(handlers.get(event) || []), handler])
        return socket
      },
      send(raw: string) {
        const event = JSON.parse(raw) as { type: string }
        if (event.type === 'session.update') {
          queueMicrotask(() => emit('message', Buffer.from(JSON.stringify({
            type: 'session.updated'
          })) as never))
        }
      },
      close() { closed = true }
    }
    queueMicrotask(() => emit('message', Buffer.from(JSON.stringify({
      type: 'session.created'
    })) as never))
    return socket
  }

  try {
    const pending = generateVoice({ text: 'Narração que será interrompida.' }, factory, controller.signal)
    await new Promise(resolve => setTimeout(resolve, 0))
    controller.abort(new Error('interrompida pelo usuário'))
    await assert.rejects(pending, /interrompida pelo usuário/)
    assert.equal(closed, true)
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previous
  }
})
