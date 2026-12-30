import 'dotenv/config'
import { serve } from '@hono/node-server'
import { app } from './app.js'
import { unlockChatGPTProvider } from './providers/chatgpt.js'
import { credentialsExist } from './chatgpt/security.js'


async function unlockChatGPTAtStartup(): Promise<void> {
  if (process.env.CHATGPT_ENABLED !== 'true') return

  if (!(await credentialsExist())) {
    console.warn('ChatGPT habilitado, mas arquivo de credenciais não encontrado.')
    return
  }

  try {
    const password = process.env.CHATGPT_PASSWORD || ''
    if (!password) throw new Error('Senha vazia.')
    await unlockChatGPTProvider(password)
    delete process.env.CHATGPT_PASSWORD
    console.log('ChatGPT desbloqueado para a equipe VIVANT.')
  } catch (error) {
    console.warn(
      'ChatGPT permanece bloqueado; os demais provedores continuam disponíveis.',
      error instanceof Error ? error.message : ''
    )
  }
}

await unlockChatGPTAtStartup()

const port = Number(process.env.PORT || 8788)
const hostname = process.env.HOST?.trim() || '127.0.0.1'
const apiKey = process.env.VIVANT_API_KEY?.trim() || ''
const loopbackHosts = new Set(['127.0.0.1', '::1', 'localhost'])

if (apiKey && apiKey.length < 32) {
  throw new Error('VIVANT_API_KEY precisa ter pelo menos 32 caracteres.')
}

if (!loopbackHosts.has(hostname) && apiKey.length < 32) {
  throw new Error(
    'Para expor a VIVANT fora do dispositivo, configure VIVANT_API_KEY com pelo menos 32 caracteres.'
  )
}

serve({
  fetch: app.fetch,
  port,
  hostname
}, (info) => {
  console.log(`VIVANT ativa em http://localhost:${info.port}`)
})
