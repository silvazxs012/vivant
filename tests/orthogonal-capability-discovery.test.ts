import test from 'node:test'
import assert from 'node:assert/strict'
import { discoverOrthogonalCapabilities } from '../src/skills/autonomous.js'

test('discovers Orthogonal API capabilities without treating them as installable Skills', async () => {
  const fetchMock: typeof fetch = async (_input, init) => {
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer test-key')
    const body = JSON.parse(String(init?.body))
    assert.equal(body.prompt, 'video editing')
    return new Response(JSON.stringify({
      success: true,
      results: [{
        name: 'Video Tools',
        slug: 'video-tools',
        description: 'Video processing APIs',
        endpoints: [{
          path: '/v1/edit',
          method: 'POST',
          description: 'Edit and render a video',
          verified: true,
          score: 0.97
        }]
      }]
    }), { status: 200 })
  }
  const results = await discoverOrthogonalCapabilities('video editing', 'test-key', fetchMock)
  assert.equal(results.length, 1)
  assert.equal(results[0].slug, 'video-tools')
  assert.equal(results[0].endpoints[0].score, 0.97)
  assert.equal(results[0].installable, false)
})

test('skips Orthogonal cleanly when no key is configured', async () => {
  let called = false
  const fetchMock: typeof fetch = async () => {
    called = true
    return new Response('{}')
  }
  assert.deepEqual(await discoverOrthogonalCapabilities('video editing', '', fetchMock), [])
  assert.equal(called, false)
})
