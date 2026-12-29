import test from 'node:test'
import assert from 'node:assert/strict'
import { validateVideoEdit, validateVideoUpload, generateVideo, editVideo, addAudioToVideo } from '../src/media/video.js'
import { writeFile } from 'node:fs/promises'

test('video upload accepts only supported MIME types and bounded non-empty files', () => {
  assert.equal(validateVideoUpload({ type: 'video/mp4', size: 1024 }), true)
  assert.equal(validateVideoUpload({ type: 'video/x-msvideo', size: 1024 }), false)
  assert.equal(validateVideoUpload({ type: 'video/mp4', size: 0 }), false)
  assert.equal(validateVideoUpload({ type: 'video/mp4', size: 19 * 1024 * 1024 }), false)
})

test('video edit validates exact operations and bounded trim parameters', () => {
  assert.equal(validateVideoEdit({ operation: 'transcode' }), true)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: 2, durationSeconds: 8 }), true)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: -1, durationSeconds: 8 }), false)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: 0, durationSeconds: 601 }), false)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: 2 }), false)
  assert.equal(validateVideoEdit({ operation: 'transcode', extra: true }), false)
  assert.equal(validateVideoEdit({ operation: 'mute' }), true)
  assert.equal(validateVideoEdit({ operation: 'speed', speedFactor: 1.5 }), true)
  assert.equal(validateVideoEdit({ operation: 'speed', speedFactor: 3 }), false)
})

test('video generation fails closed when provider configuration is missing', async () => {
  const previousToken = process.env.REPLICATE_API_TOKEN
  const previousModel = process.env.REPLICATE_VIDEO_MODEL
  delete process.env.REPLICATE_API_TOKEN
  delete process.env.REPLICATE_VIDEO_MODEL
  try {
    await assert.rejects(
      generateVideo('A cinematic landscape', async () => {
        throw new Error('Network must not be called without credentials')
      }),
      /Configure REPLICATE_API_TOKEN/
    )
  } finally {
    if (previousToken !== undefined) process.env.REPLICATE_API_TOKEN = previousToken
    if (previousModel !== undefined) process.env.REPLICATE_VIDEO_MODEL = previousModel
  }
})

test('video editor passes only fixed FFmpeg arguments and returns the generated MP4', async () => {
  const file = {
    type: 'video/mp4',
    size: 4,
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
  }
  let receivedArgs: string[] = []
  const result = await editVideo(file, {
    operation: 'trim',
    startSeconds: 1.5,
    durationSeconds: 4
  }, async args => {
    receivedArgs = args
    await writeFile(args[args.length - 1], Buffer.from([0, 0, 0, 1]))
  })
  assert.ok(receivedArgs.includes('-ss'))
  assert.ok(receivedArgs.includes('1.5'))
  assert.ok(receivedArgs.includes('-t'))
  assert.ok(receivedArgs.includes('4'))
  assert.equal(receivedArgs.includes(';'), false)
  assert.equal(result.mimeType, 'video/mp4')
  assert.equal(Buffer.from(result.base64, 'base64').length, 4)
})

test('video generation downloads only bounded MP4 output from Replicate delivery domains', async () => {
  const previousToken = process.env.REPLICATE_API_TOKEN
  const previousModel = process.env.REPLICATE_VIDEO_MODEL
  process.env.REPLICATE_API_TOKEN = 'test-token'
  process.env.REPLICATE_VIDEO_MODEL = 'provider/video-model'
  let calls = 0
  try {
    const result = await generateVideo('A sunrise over the ocean', async () => {
      calls++
      if (calls === 1) return new Response(JSON.stringify({
        status: 'succeeded',
        output: 'https://replicate.delivery/test/video.mp4',
        urls: { get: 'https://api.replicate.com/v1/predictions/123' }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      return new Response(new Uint8Array([0, 0, 0, 1]), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' }
      })
    })
    assert.equal(result.provider, 'replicate')
    assert.equal(Buffer.from(result.base64, 'base64').length, 4)
  } finally {
    if (previousToken === undefined) delete process.env.REPLICATE_API_TOKEN
    else process.env.REPLICATE_API_TOKEN = previousToken
    if (previousModel === undefined) delete process.env.REPLICATE_VIDEO_MODEL
    else process.env.REPLICATE_VIDEO_MODEL = previousModel
  }
})

test('video generation rejects provider output URLs outside the allowed delivery host', async () => {
  const previousToken = process.env.REPLICATE_API_TOKEN
  const previousModel = process.env.REPLICATE_VIDEO_MODEL
  process.env.REPLICATE_API_TOKEN = 'test-token'
  process.env.REPLICATE_VIDEO_MODEL = 'provider/video-model'
  try {
    await assert.rejects(generateVideo('A sunrise', async () => new Response(JSON.stringify({
      status: 'succeeded',
      output: 'https://127.0.0.1/private',
      urls: { get: 'https://api.replicate.com/v1/predictions/123' }
    }), { status: 200 })), /domínio de vídeo não permitido/)
  } finally {
    if (previousToken === undefined) delete process.env.REPLICATE_API_TOKEN
    else process.env.REPLICATE_API_TOKEN = previousToken
    if (previousModel === undefined) delete process.env.REPLICATE_VIDEO_MODEL
    else process.env.REPLICATE_VIDEO_MODEL = previousModel
  }
})

test('video editor supports audio mute and bounded speed changes', async () => {
  const file = { type: 'video/mp4', size: 1, arrayBuffer: async () => new Uint8Array([1]).buffer }
  let muteArgs: string[] = []
  await editVideo(file, { operation: 'mute' }, async args => {
    muteArgs = args
    await writeFile(args[args.length - 1], Buffer.from([1]))
  })
  assert.ok(muteArgs.includes('-map'))
  assert.equal(muteArgs.includes('0:a?'), false)
  let speedArgs: string[] = []
  await editVideo(file, { operation: 'speed', speedFactor: 1.5 }, async args => {
    speedArgs = args
    await writeFile(args[args.length - 1], Buffer.from([1]))
  })
  assert.ok(speedArgs.includes('setpts=PTS/1.5'))
  assert.ok(speedArgs.includes('atempo=1.5'))
})

test('video and voice artifacts can be combined into one MP4', async () => {
  const video = { type: 'video/mp4', size: 1, arrayBuffer: async () => new Uint8Array([1]).buffer }
  const audio = { type: 'audio/wav', size: 1, arrayBuffer: async () => new Uint8Array([2]).buffer }
  let args: string[] = []
  const result = await addAudioToVideo(video, audio, async received => {
    args = received
    await writeFile(received[received.length - 1], Buffer.from([0, 0, 0, 1]))
  })
  assert.ok(args.includes('0:v:0'))
  assert.ok(args.includes('1:a:0'))
  assert.ok(args.includes('-shortest'))
  assert.equal(result.filename, 'vivant-video-com-narracao.mp4')
  assert.equal(result.mimeType, 'video/mp4')
})


test('cancels the remote Replicate prediction when video generation is interrupted', async () => {
  const previousToken = process.env.REPLICATE_API_TOKEN
  const previousModel = process.env.REPLICATE_VIDEO_MODEL
  process.env.REPLICATE_API_TOKEN = 'test-cancel-token'
  process.env.REPLICATE_VIDEO_MODEL = 'provider/video-model'
  const controller = new AbortController()
  const calls: Array<{ url: string; method?: string; prefer?: string }> = []
  try {
    const pending = generateVideo('A cinematic landscape', async (input, init) => {
      const url = String(input)
      const headers = init?.headers as Record<string, string> | undefined
      calls.push({ url, method: init?.method, prefer: headers?.Prefer })
      if (init?.method === 'POST' && url.endsWith('/predictions')) {
        return new Response(JSON.stringify({
          id: 'prediction-123',
          status: 'starting',
          urls: {
            get: 'https://api.replicate.com/v1/predictions/prediction-123',
            cancel: 'https://api.replicate.com/v1/predictions/prediction-123/cancel'
          }
        }), { status: 201 })
      }
      if (init?.method === 'POST' && url.endsWith('/cancel')) {
        return new Response('{}', { status: 200 })
      }
      throw new Error('Unexpected provider request: ' + url)
    }, controller.signal)

    await new Promise(resolve => setTimeout(resolve, 10))
    controller.abort(new Error('vídeo interrompido pelo usuário'))
    await assert.rejects(pending, /vídeo interrompido pelo usuário/)
    assert.equal(calls[0]?.prefer, 'wait=0')
    assert.ok(calls.some(call =>
      call.method === 'POST' && call.url.endsWith('/cancel')
    ))
  } finally {
    if (previousToken === undefined) delete process.env.REPLICATE_API_TOKEN
    else process.env.REPLICATE_API_TOKEN = previousToken
    if (previousModel === undefined) delete process.env.REPLICATE_VIDEO_MODEL
    else process.env.REPLICATE_VIDEO_MODEL = previousModel
  }
})


test('video editing forwards cancellation to the FFmpeg process runner', async () => {
  const file = {
    type: 'video/mp4',
    size: 1,
    arrayBuffer: async () => new Uint8Array([1]).buffer
  }
  const controller = new AbortController()
  let receivedSignal: AbortSignal | undefined
  let markStarted!: () => void
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const pending = editVideo(file, { operation: 'transcode' }, async (_args, _timeout, signal) => {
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
  controller.abort(new Error('edição de vídeo cancelada'))
  await assert.rejects(pending, /edição de vídeo cancelada/)
})
