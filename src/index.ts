import 'dotenv/config'
import { serve } from '@hono/node-server'
import { app } from './app.js'
import { stdin, stdout } from 'node:process'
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

serve({
  fetch: app.fetch,
  port
}, (info) => {
  console.log(`VIVANT ativa em http://localhost:${info.port}`)
})
