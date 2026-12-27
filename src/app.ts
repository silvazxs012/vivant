import { Hono } from 'hono'
import { AGENTS } from './agents/catalog.js'
import { runOrchestration } from './orchestrator/index.js'
import { createProviderFromEnv, getProviderStatus } from './providers/registry.js'

export const app = new Hono()

app.get('/', (c) => {
  return c.json({
    name: 'VIVANT',
    version: '0.3.0',
    status: 'operational',
    architecture: 'multi-agent'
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

  const provider = createProviderFromEnv()

  if (!provider) {
    return c.json({
      error: 'Nenhum provedor configurado.',
      setup: 'Configure VIVANT_PROVIDER e as credenciais no arquivo .env.'
    }, 503)
  }

  try {
    const result = await runOrchestration(
      provider,
      body.message.trim(),
      typeof body.system === 'string' ? body.system : undefined
    )

    return c.json(result)
  } catch {
    return c.json({
      error: 'Falha durante a execução dos agentes.'
    }, 502)
  }
})
