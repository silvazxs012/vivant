import 'dotenv/config'
import { serve } from '@hono/node-server'
import { app } from './app.js'
import { unlockChatGPTProvider } from './providers/chatgpt.js'
import { credentialsExist } from './chatgpt/security.js'
import { configureAutoUnlock, readAutoUnlockKey } from './chatgpt/auto-unlock.js'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'

async function unlockChatGPTAtStartup(): Promise<void> {
  // A presença de credenciais habilita a conexão automaticamente.

  if (!(await credentialsExist())) {
    console.warn('ChatGPT habilitado, mas arquivo de credenciais não encontrado.')
    return
  }

  try {
    let savedKey: string | null = null
    try {
      savedKey = await readAutoUnlockKey()
    } catch {
      console.warn('A chave local de desbloqueio automático está inválida; será solicitada uma migração única.')
    }
    if (savedKey) {
      try {
        await unlockChatGPTProvider(savedKey)
        console.log('ChatGPT conectado automaticamente à VIVANT.')
        return
      } catch {
        console.warn('A chave de desbloqueio automático não abriu as credenciais; será necessária uma migração única.')
      }
    }

    if (!stdin.isTTY) {
      throw new Error('Primeiro desbloqueio automático: inicie a VIVANT em um terminal interativo uma vez.')
    }

    const rl = createInterface({ input: stdin, output: stdout })
    let password = ''
    try {
      password = await rl.question('Uma única vez: informe a senha local da conexão ChatGPT para ativar o início automático: ')
    } finally {
      rl.close()
    }
    if (!password) throw new Error('Senha local vazia.')

    // Valida a senha e os escopos antes de criar a chave local persistente.
    try {
      await unlockChatGPTProvider(password)
    } catch {
      throw new Error(
        'A senha não abriu as credenciais. Se esta conexão já tinha desbloqueio automático e data/chatgpt.autounlock.key foi perdido ou corrompido, reconecte o ChatGPT com npm run chatgpt:connect; a senha antiga não recupera tokens já recriptografados.'
      )
    }
    const autoUnlockKey = await configureAutoUnlock(password)
    // A instância em memória também passa a usar a chave local para que futuras
    // renovações de token continuem gravando credenciais no formato automático.
    await unlockChatGPTProvider(autoUnlockKey)
    console.log('ChatGPT conectado. Desbloqueio automático configurado para as próximas inicializações.')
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
