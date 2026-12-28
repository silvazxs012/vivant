import test from 'node:test'
import assert from 'node:assert/strict'
import {
  searchOrthogonalApis,
  getOrthogonalEndpointDetails,
  runOrthogonalApi,
  validOrthogonalPath
} from '../src/orthogonal/client.js'

const KEY = 'orth_test_123456789012'

function withEnv(values: Record<string, string | undefined>, run: () => Promise<void>) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]))
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  return run().finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

test('validates Orthogonal endpoint paths', () => {
  assert.equal(validOrthogonalPath('/v1/search'), true)
  assert.equal(validOrthogonalPath('/v1/items/{id}'), true)
  assert.equal(validOrthogonalPath('//evil.example/path'), false)
  assert.equal(validOrthogonalPath('/v1/../admin'), false)
  assert.equal(validOrthogonalPath('/v1/search?x=1'), false)
})

test('searches the official Orthogonal API catalog', async () => withEnv({ ORTHOGONAL_API_KEY: KEY }, async () => {
  const fetchMock: typeof fetch = async (input, init) => {
    assert.equal(String(input), 'https://www.orthogonal.com/v1/search')
    assert.equal((init?.headers as Record<string, string>).Authorization, `Bearer ${KEY}`)
    assert.deepEqual(JSON.parse(String(init?.body)), { prompt: 'web research and scraping', limit: 8 })
    return new Response(JSON.stringify({
      success: true,
      results: [{
        name: 'Tavily',
        slug: 'tavily',
        description: 'Web search and research',
        endpoints: [{
          path: '/search',
          method: 'POST',
          description: 'Search the web',
          isPayable: true,
          verified: true,
          score: 0.96
        }]
      }]
    }), { status: 200 })
  }
  const results = await searchOrthogonalApis('web research and scraping', 8, undefined, fetchMock)
  assert.equal(results[0].slug, 'tavily')
  assert.equal(results[0].endpoints[0].verified, true)
  assert.equal(results[0].endpoints[0].score, 0.96)
}))

test('gets endpoint details before any API execution', async () => withEnv({ ORTHOGONAL_API_KEY: KEY }, async () => {
  const fetchMock: typeof fetch = async (_input, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)), { api: 'tavily', path: '/search' })
    return new Response(JSON.stringify({
      success: true,
      api: { slug: 'tavily', verified: true },
      endpoint: { path: '/search', method: 'POST', description: 'Search the web', isPayable: false, bodyParams: [{ name: 'query' }] }
    }), { status: 200 })
  }
  const details = await getOrthogonalEndpointDetails('tavily', '/search', undefined, fetchMock)
  assert.equal(details.endpoint?.isPayable, false)
}))

test('blocks paid calls unless the owner explicitly enables them', async () => withEnv({
  ORTHOGONAL_API_KEY: KEY,
  ORTHOGONAL_ALLOW_PAID_CALLS: 'false',
  ORTHOGONAL_ALLOW_SIDE_EFFECTS: 'false'
}, async () => {
  let runs = 0
  const fetchMock: typeof fetch = async input => {
    if (String(input).endsWith('/details')) {
      return new Response(JSON.stringify({
        success: true,
        api: { verified: true }, endpoint: { path: '/search', method: 'POST', description: 'Search public data', isPayable: true, price: '$0.01' }
      }), { status: 200 })
    }
    runs++
    return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 })
  }
  await assert.rejects(
    runOrthogonalApi({ api: 'tavily', path: '/search', body: { query: 'test' } }, undefined, fetchMock),
    /Chamada paga bloqueada/
  )
  assert.equal(runs, 0)
}))

test('executes a free read-only endpoint with an idempotency key', async () => withEnv({
  ORTHOGONAL_API_KEY: KEY,
  ORTHOGONAL_ALLOW_PAID_CALLS: 'false',
  ORTHOGONAL_ALLOW_SIDE_EFFECTS: 'false'
}, async () => {
  let runs = 0
  const fetchMock: typeof fetch = async (input, init) => {
    if (String(input).endsWith('/details')) {
      return new Response(JSON.stringify({
        success: true,
        api: { verified: true }, endpoint: { path: '/search', method: 'GET', description: 'Search public records', isPayable: false, queryParams: [{ name: 'q' }] }
      }), { status: 200 })
    }
    runs++
    assert.match((init?.headers as Record<string, string>)['Idempotency-Key'], /^[0-9a-f-]{36}$/)
    return new Response(JSON.stringify({
      success: true,
      priceCents: 0,
      requestId: 'run_test_123',
      data: { results: [] }
    }), { status: 200 })
  }
  const result = await runOrthogonalApi({ api: 'catalog', path: '/search', query: { q: 'test' } }, undefined, fetchMock)
  assert.equal(runs, 1)
  assert.equal(result.success, true)
  assert.equal(result.requestId, 'run_test_123')
}))
