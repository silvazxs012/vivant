import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ToolRegistry, createWorkspaceToolRegistry,
  type ToolDefinition
} from '../src/tools/registry.js'
import { WorkspaceStore } from '../src/workspace/store.js'
import { createTavilySearchTool } from '../src/tools/web-search.js'

test('lista ferramentas autorizadas', () => {
  const registry = new ToolRegistry()
  assert.ok(registry.listForAgent('reasoning')
    .some(tool => tool.name === 'text.analyze'))
})

test('analisa texto', async () => {
  const registry = new ToolRegistry()
  const result = await registry.execute(
    'reasoning', 'text.analyze',
    { text: 'Olá mundo\nVIVANT' }
  )
  assert.deepEqual(result.output, {
    characters: 16, words: 3, lines: 2
  })
})

test('retorna data ISO', async () => {
  const registry = new ToolRegistry()
  const result = await registry.execute(
    'research', 'time.current', {}
  )
  assert.ok(Number.isFinite(Date.parse(
    (result.output as { iso: string }).iso
  )))
})

test('bloqueia agente sem permissão', async () => {
  const registry = new ToolRegistry()
  await assert.rejects(
    registry.execute('unknown', 'text.analyze', { text: 'x' }),
    /sem permissão/
  )
})

test('bloqueia argumentos inválidos', async () => {
  const registry = new ToolRegistry()
  await assert.rejects(
    registry.execute('reasoning', 'text.analyze', { text: 123 }),
    /Argumentos inválidos/
  )
  await assert.rejects(
    registry.execute('reasoning', 'text.analyze',
      { text: 'x', extra: true }),
    /Argumentos inválidos/
  )
})

test('bloqueia ferramentas inexistentes', async () => {
  const registry = new ToolRegistry()
  await assert.rejects(
    registry.execute('reasoning', 'shell.execute', {}),
    /não encontrada/
  )
})

test('registra timeout e falha', async () => {
  const records: string[] = []
  const registry = new ToolRegistry(record =>
    records.push(record.status)
  )
  const slow: ToolDefinition = {
    name: 'test.slow',
    description: 'Teste de timeout',
    agents: ['reasoning'],
    timeoutMs: 20,
    validate: (value): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null &&
      !Array.isArray(value) && Object.keys(value).length === 0,
    execute: async () =>
      new Promise(resolve => setTimeout(() => resolve('fim'), 100))
  }
  registry.register(slow)
  await assert.rejects(
    registry.execute('reasoning', 'test.slow', {}),
    /Tempo limite/
  )
  assert.deepEqual(records, ['failed'])
})

test('persiste auditoria no Workspace', async () => {
  const store = new WorkspaceStore(':memory:')
  const id = store.createWorkspace('Teste')
  const registry = createWorkspaceToolRegistry(store, id)
  await registry.execute(
    'reasoning', 'text.analyze', { text: 'um dois três' }
  )
  const result = store.getWorkspace(id)
  assert.ok(result)
  assert.equal(result.toolCalls.length, 1)
  assert.equal(result.toolCalls[0].tool_name, 'text.analyze')
  assert.equal(result.toolCalls[0].status, 'success')
  store.close()
})

test('calcula expressões matemáticas', async () => {
  const registry = new ToolRegistry()

  const result = await registry.execute(
    'reasoning',
    'math.calculate',
    { expression: '2 + 3 * (4 - 1)' }
  )

  assert.deepEqual(result.output, {
    expression: '2 + 3 * (4 - 1)',
    result: 11
  })
})

test('respeita precedência e expoentes', async () => {
  const registry = new ToolRegistry()

  const result = await registry.execute(
    'reasoning',
    'math.calculate',
    { expression: '2^3 + 10 / 2' }
  )

  assert.equal(
    (result.output as { result: number }).result,
    13
  )
})

test('aceita números negativos', async () => {
  const registry = new ToolRegistry()

  const result = await registry.execute(
    'reasoning',
    'math.calculate',
    { expression: '-5 + 8' }
  )

  assert.equal(
    (result.output as { result: number }).result,
    3
  )
})

test('bloqueia divisão por zero', async () => {
  const registry = new ToolRegistry()

  await assert.rejects(
    registry.execute(
      'reasoning',
      'math.calculate',
      { expression: '10 / 0' }
    ),
    /Divisão por zero/
  )
})

test('bloqueia código e caracteres inválidos', async () => {
  const registry = new ToolRegistry()

  await assert.rejects(
    registry.execute(
      'reasoning',
      'math.calculate',
      { expression: 'process.exit()' }
    ),
    /caracteres inválidos/
  )
})

test('bloqueia expressões matemáticas malformadas', async () => {
  const registry = new ToolRegistry()

  await assert.rejects(
    registry.execute(
      'reasoning',
      'math.calculate',
      { expression: '(2 + 3' }
    ),
    /Parênteses/
  )
})

test('retorna data e hora no fuso solicitado', async () => {
  const registry = new ToolRegistry()

  const result = await registry.execute(
    'research',
    'time.current',
    { timezone: 'America/Sao_Paulo' }
  )

  const output = result.output as {
    iso: string
    timezone: string
    local: string
    timestamp: number
  }

  assert.equal(output.timezone, 'America/Sao_Paulo')
  assert.match(output.local, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  assert.ok(Number.isFinite(Date.parse(output.iso)))
  assert.ok(Number.isFinite(output.timestamp))
})

test('bloqueia fuso horário inválido', async () => {
  const registry = new ToolRegistry()

  await assert.rejects(
    registry.execute(
      'research',
      'time.current',
      { timezone: 'Fuso/Inexistente' }
    ),
    /Argumentos inválidos/
  )
})

test('bloqueia propriedades extras em time.current', async () => {
  const registry = new ToolRegistry()

  await assert.rejects(
    registry.execute(
      'research',
      'time.current',
      { timezone: 'UTC', extra: true }
    ),
    /Argumentos inválidos/
  )
})


test('registra tentativas bloqueadas na auditoria', async () => {
  const records: Array<{
    agentId: string
    toolName: string
    status: string
    durationMs: number
    error: string | null
  }> = []

  const registry = new ToolRegistry(record => {
    records.push(record)
  })

  await assert.rejects(
    registry.execute('reasoning', 'shell.execute', {}),
    /não encontrada/
  )

  await assert.rejects(
    registry.execute('unknown', 'text.analyze', { text: 'x' }),
    /sem permissão/
  )

  await assert.rejects(
    registry.execute('reasoning', 'text.analyze', { text: 123 }),
    /Argumentos inválidos/
  )

  assert.equal(records.length, 3)
  assert.deepEqual(
    records.map(record => record.status),
    ['failed', 'failed', 'failed']
  )
  assert.match(records[0].error ?? '', /não encontrada/)
  assert.match(records[1].error ?? '', /sem permissão/)
  assert.match(records[2].error ?? '', /Argumentos inválidos/)
  assert.ok(records.every(record => record.durationMs >= 0))
})

test('não registra o conteúdo dos argumentos na auditoria', async () => {
  const records: string[] = []
  const registry = new ToolRegistry(record => {
    records.push(JSON.stringify(record))
  })

  await assert.rejects(
    registry.execute(
      'reasoning',
      'text.analyze',
      {
        text: 123,
        private: 'DADO-PRIVADO-NAO-REGISTRAR'
      }
    ),
    /Argumentos inválidos/
  )

  assert.ok(records.every(
    record => !record.includes('DADO-PRIVADO-NAO-REGISTRAR')
  ))
})


test('web.search valida a consulta e quantidade de resultados', () => {
  const tool = createTavilySearchTool('fake-test-key')

  assert.equal(tool.validate({ query: 'VIVANT', max_results: 3 }), true)
  assert.equal(tool.validate({ query: 'x' }), false)
  assert.equal(tool.validate({ query: 'pesquisa', max_results: 6 }), false)
  assert.equal(tool.validate({ query: 'pesquisa', extra: true }), false)
})

test('web.search bloqueia execução sem chave', async () => {
  const tool = createTavilySearchTool(undefined)

  await assert.rejects(
    Promise.resolve().then(() => tool.execute({ query: 'teste' })),
    /TAVILY_API_KEY ausente/
  )
})

test('web.search interpreta resposta simulada do Tavily', async () => {
  let requestBody: Record<string, unknown> | undefined

  const fakeFetch: typeof fetch = async (_url, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>

    return new Response(JSON.stringify({
      results: [{
        title: 'Documentação VIVANT',
        url: 'https://example.com/docs',
        content: 'Informação de teste.',
        score: 0.95,
        published_date: '2026-12-27'
      }]
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  const tool = createTavilySearchTool('fake-test-key', fakeFetch)
  const output = await tool.execute({ query: 'VIVANT', max_results: 2 }) as {
    provider: string
    resultCount: number
    results: Array<{ title: string; url: string }>
  }

  assert.equal(requestBody?.api_key, 'fake-test-key')
  assert.equal(requestBody?.search_depth, 'basic')
  assert.equal(output.provider, 'tavily')
  assert.equal(output.resultCount, 1)
  assert.equal(output.results[0].title, 'Documentação VIVANT')
})

test('web.search identifica limite do provedor', async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response('limite', { status: 429 })

  const tool = createTavilySearchTool('fake-test-key', fakeFetch)

  await assert.rejects(
    Promise.resolve().then(() => tool.execute({ query: 'teste' })),
    /Limite de pesquisas/
  )
})

test('web.search rejeita resposta sem resultados válidos', async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ results: 'inválido' }), {
      status: 200
    })

  const tool = createTavilySearchTool('fake-test-key', fakeFetch)

  await assert.rejects(
    Promise.resolve().then(() => tool.execute({ query: 'teste' })),
    /Formato de resposta inesperado/
  )
})
