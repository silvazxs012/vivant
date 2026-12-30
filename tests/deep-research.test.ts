import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  deepResearch,
  validateResearchQueries
} from '../src/research/deep-research.js'
import { ToolRegistry } from '../src/tools/registry.js'
import { registerResearchTools } from '../src/tools/research.js'

test('validates one to five bounded research queries', () => {
  assert.equal(validateResearchQueries(['consulta atual']), true)
  assert.equal(validateResearchQueries([]), false)
  assert.equal(validateResearchQueries(Array.from({ length: 6 }, () => 'query')), false)
  assert.equal(validateResearchQueries(['x'.repeat(241)]), false)
  assert.equal(validateResearchQueries([null]), false)
})

test('runs complementary searches, deduplicates URLs and rejects unsafe source URLs', async () => {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input)
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    requests.push({ url, body })
    return new Response(JSON.stringify({
      results: [
        {
          title: 'Fonte principal',
          url: 'https://example.com/report#section',
          content: 'Dados e contexto da fonte principal.',
          score: 0.95
        },
        {
          title: 'Fonte duplicada',
          url: 'https://example.com/report',
          content: 'Versão duplicada com pontuação menor.',
          score: 0.4
        },
        {
          title: 'URL perigosa',
          url: 'javascript:alert(1)',
          content: 'Não deve entrar no resultado.',
          score: 1
        },
        {
          title: 'URL longa',
          url: `https://example.com/${'a'.repeat(400)}`,
          content: 'Não deve entrar no resultado.',
          score: 1
        }
      ]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  const result = await deepResearch(
    ['  mercado atual  ', 'concorrentes e tendências'],
    { apiKey: 'test-secret', fetchImpl }
  )

  assert.equal(requests.length, 2)
  assert.ok(requests.every(item => item.url === 'https://api.tavily.com/search'))
  assert.ok(requests.every(item => item.body.api_key === 'test-secret'))
  assert.ok(requests.every(item => item.body.search_depth === 'advanced'))
  assert.deepEqual(result.queries, ['mercado atual', 'concorrentes e tendências'])
  assert.equal(result.sources.length, 1)
  assert.equal(result.sources[0].url, 'https://example.com/report')
  assert.equal(result.sources[0].score, 0.95)
  assert.match(result.note, /dados não confiáveis/)
})

test('deduplicates repeated input queries before making provider requests', async () => {
  let calls = 0
  const fetchImpl: typeof fetch = async () => {
    calls++
    return new Response(JSON.stringify({ results: [] }), { status: 200 })
  }
  const result = await deepResearch(
    ['mesma consulta', 'mesma  consulta', 'outra consulta'],
    { apiKey: 'test-secret', fetchImpl }
  )
  assert.equal(calls, 2)
  assert.deepEqual(result.queries, ['mesma consulta', 'outra consulta'])
  assert.equal(result.sources.length, 0)
})

test('rejects missing credentials, invalid timeouts and provider errors', async () => {
  await assert.rejects(deepResearch(['consulta'], { apiKey: '' }), /TAVILY_API_KEY/)
  await assert.rejects(deepResearch(['consulta'], { apiKey: 'key', timeoutMs: 500 }), /Timeout/)
  await assert.rejects(deepResearch(['consulta'], {
    apiKey: 'key',
    fetchImpl: async () => new Response('unavailable', { status: 503 })
  }), /HTTP 503/)
})

test('propagates cancellation before making external requests', async () => {
  const controller = new AbortController()
  controller.abort(new Error('cancelled by user'))
  let calls = 0
  await assert.rejects(deepResearch(['consulta'], {
    apiKey: 'key',
    signal: controller.signal,
    fetchImpl: async () => {
      calls++
      return new Response(JSON.stringify({ results: [] }), { status: 200 })
    }
  }), /cancelled by user/)
  assert.equal(calls, 0)
})

test('registers deep research only when Tavily credentials are configured', () => {
  const unavailable = new ToolRegistry()
  registerResearchTools(unavailable, {})
  assert.equal(unavailable.listForAgent('research').some(tool => tool.name === 'research.deep'), false)

  const available = new ToolRegistry()
  registerResearchTools(available, { TAVILY_API_KEY: 'configured' })
  assert.equal(available.listForAgent('research').some(tool => tool.name === 'research.deep'), true)
  assert.equal(available.listForAgent('programming').some(tool => tool.name === 'research.deep'), false)
})
