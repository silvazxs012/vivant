import { Hono } from 'hono'
import { createProviderFromEnv, getProviderStatus } from './providers/registry.js'

export const app = new Hono()

app.get('/', (c) => {
  return c.json({
    name: 'VIVANT',
    version: '0.2.0',
    status: 'operational'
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
    const result = await provider.generate({
      message: body.message,
      system: typeof body.system === 'string' ? body.system : undefined
    })

    return c.json(result)
  } catch {
    return c.json({
      error: 'Falha ao consultar o provedor de IA.'
    }, 502)
  }
})
