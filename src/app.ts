import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { timingSafeEqual } from 'node:crypto'
import { AGENTS } from './agents/catalog.js'
import { runOrchestration } from './orchestrator/index.js'
import {
  createProvidersFromEnv,
  getProviderStatus
} from './providers/registry.js'
import { getWorkspaceStore } from './workspace/store.js'
import { MemoryRetriever } from './memory/retrieval.js'
import { getMemoryStore } from './memory/store.js'
import { consolidateConversationMemory } from './memory/consolidation.js'

export const app = new Hono()

// Limita o corpo antes de interpretar JSON para evitar requisições excessivas.
app.use('/api/chat', bodyLimit({
  maxSize: 64 * 1024,
  onError: c => c.json({ error: 'Corpo da requisição muito grande.' }, 413)
}))

// Quando configurada, a chave protege a rota que consome provedores e ferramentas.
app.use('/api/chat', async (c, next) => {
  const expected = process.env.VIVANT_API_KEY?.trim()
  if (!expected) return next()

  const authorization = c.req.header('Authorization') || ''
  const provided = authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : ''
  const actualBuffer = Buffer.from(provided)
  const expectedBuffer = Buffer.from(expected)

  if (
    !provided ||
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return c.json({ error: 'Não autorizado.' }, 401)
  }

  await next()
})

app.get('/', (c) => {
  return c.json({
    name: 'VIVANT',
    version: '0.4.0',
    status: 'operational',
    architecture: 'multi-agent',
    workspace: 'sqlite'
  })
})

app.get('/api/health', (c) => {
  return c.json({
    status: 'ok',
    system: 'VIVANT',
    timestamp: new Date().toISOString()
  })
})

app.get('/api/models', (c) => {
  return c.json(getProviderStatus())
})

app.get('/api/agents', (c) => {
  return c.json({
    agents: AGENTS.map(({ id, name, description }) => ({
      id,
      name,
      description
    }))
  })
})

app.post('/api/chat', async (c) => {
  let body: { message?: unknown; system?: unknown }

  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }

  if (typeof body.message !== 'string' || !body.message.trim()) {
    return c.json({ error: 'Informe uma mensagem válida.' }, 400)
  }

  if (body.message.length > 20000) {
    return c.json({ error: 'Mensagem muito longa.' }, 400)
  }

  if (typeof body.system === 'string' && body.system.length > 20000) {
    return c.json({ error: 'Instruções de sistema muito longas.' }, 400)
  }

  const providers = createProvidersFromEnv()

  if (!providers.length) {
    return c.json({
      error: 'Nenhum provedor configurado.',
      setup: 'Configure as credenciais e modelos no arquivo .env.'
    }, 503)
  }

  try {
    const memoryStore = getMemoryStore()
    const result = await runOrchestration(
      providers,
      body.message.trim(),
      typeof body.system === 'string' ? body.system : undefined,
      getWorkspaceStore(),
      new MemoryRetriever(memoryStore)
    )

    // Persist only explicit, durable statements after a successful response.
    // Memory failures must never turn a completed chat into an API failure.
    let memorySaved = false
    try {
      memorySaved = consolidateConversationMemory(
        memoryStore,
        body.message.trim()
      ).saved
    } catch {
      memorySaved = false
    }

    return c.json({ ...result, memory: { saved: memorySaved } })
  } catch {
    return c.json({
      error: 'Falha durante a execução dos agentes.'
    }, 502)
  }
})
