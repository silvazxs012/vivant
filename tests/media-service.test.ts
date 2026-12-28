import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateMediaFile, validateMediaPrompt } from '../src/media/service.js'

test('accepts bounded prompts and rejects empty or oversized prompts', () => {
  assert.equal(validateMediaPrompt('Descreva esta imagem.'), true)
  assert.equal(validateMediaPrompt('   '), false)
  assert.equal(validateMediaPrompt('x'.repeat(4001)), false)
})

test('validates image MIME types and size limits', () => {
  assert.equal(validateMediaFile({ type: 'image/png', size: 1024 }, 'image'), true)
  assert.equal(validateMediaFile({ type: 'image/svg+xml', size: 1024 }, 'image'), false)
  assert.equal(validateMediaFile({ type: 'image/jpeg', size: 10 * 1024 * 1024 + 1 }, 'image'), false)
})

test('validates video MIME types and size limits', () => {
  assert.equal(validateMediaFile({ type: 'video/mp4', size: 1024 }, 'video'), true)
  assert.equal(validateMediaFile({ type: 'video/x-msvideo', size: 1024 }, 'video'), false)
  assert.equal(validateMediaFile({ type: 'video/mp4', size: 18 * 1024 * 1024 + 1 }, 'video'), false)
})

test('uploads videos through Files API, waits for ACTIVE, analyzes and deletes remote file', async () => {
  const { analyzeMedia } = await import('../src/media/service.js')
  const previousKey = process.env.GEMINI_API_KEY
  const previousFetch = globalThis.fetch
  process.env.GEMINI_API_KEY = 'test-key'
  const calls: Array<{ url: string; init?: RequestInit }> = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.endsWith('/upload/v1beta/files')) {
      return new Response('', {
        status: 200,
        headers: { 'x-goog-upload-url': 'https://upload.test/session' }
      })
    }
    if (url === 'https://upload.test/session') {
      return new Response(JSON.stringify({
        file: {
          name: 'files/test-video',
          uri: 'https://generativelanguage.googleapis.com/v1beta/files/test-video',
          mimeType: 'video/mp4',
          state: 'PROCESSING'
        }
      }), { status: 200 })
    }
    if (url.endsWith('/v1beta/files/test-video') && init?.method === 'DELETE') {
      return new Response('{}', { status: 200 })
    }
    if (url.endsWith('/v1beta/files/test-video')) {
      return new Response(JSON.stringify({
        file: {
          name: 'files/test-video',
          uri: 'https://generativelanguage.googleapis.com/v1beta/files/test-video',
          mimeType: 'video/mp4',
          state: 'ACTIVE'
        }
      }), { status: 200 })
    }
    if (url.includes(':generateContent')) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Resumo do vídeo.' }] } }]
      }), { status: 200 })
    }
    return new Response('{}', { status: 404 })
  }) as typeof fetch

  try {
    const result = await analyzeMedia({
      type: 'video/mp4',
      size: 1024,
      async arrayBuffer() { return new Uint8Array([1, 2, 3]).buffer }
    }, 'video', 'Resuma o vídeo.')
    assert.equal(result.text, 'Resumo do vídeo.')
    assert.ok(calls.some(call => call.url === 'https://upload.test/session'))
    assert.ok(calls.some(call => call.url.includes(':generateContent')))
    assert.ok(calls.some(call => call.init?.method === 'DELETE'))
    const generation = calls.find(call => call.url.includes(':generateContent'))
    const body = JSON.parse(String(generation?.init?.body))
    assert.ok(body.contents[0].parts.some((part: any) => part.fileData?.fileUri))
  } finally {
    globalThis.fetch = previousFetch
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previousKey
  }
})
