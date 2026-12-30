import { loadEnvFile } from 'node:process'

loadEnvFile('.env')

const originalFetch = globalThis.fetch.bind(globalThis)
const groqCalls: number[] = []

globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url

  const isGroq = url.includes('api.groq.com/openai/v1/chat/completions')

  const response = await originalFetch(input, init)

  if (isGroq) groqCalls.push(response.status)

  return response
}

const { app } = await import('../src/app.js')

console.log('===== TESTE DA ROTA REAL DA VIVANT =====')

const modelsResponse = await app.request('/api/models')
const models = await modelsResponse.json() as {
  providers?: Array<{ name: string; model: string }>
}

console.log('Provedores registrados:',
  models.providers?.map(p => `${p.name} (${p.model})`) || [])

if (!models.providers?.some(p => p.name === 'groq')) {
  console.error('ERRO: Groq não aparece no registro ativo.')
  process.exit(1)
}

console.log('\nEnviando tarefa de programação pela rota /api/chat...')

const headers: Record<string, string> = {
  'Content-Type': 'application/json'
}
if (process.env.VIVANT_API_KEY) {
  headers.Authorization = `Bearer ${process.env.VIVANT_API_KEY}`
}

const response = await app.request('/api/chat', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    message: 'Escreva uma função TypeScript chamada somar que receba dois números e retorne a soma.'
  })
})

const data = await response.json() as {
  error?: string
  text?: string
  provider?: string
  model?: string
  executions?: number
  agents?: string[]
}

console.log('\nHTTP da VIVANT:', response.status)
console.log('Chamadas reais ao Groq:', groqCalls.length)
console.log('Status das chamadas Groq:', groqCalls)

if (!response.ok) {
  console.error('ERRO DA VIVANT:', data.error || 'Falha sem detalhes')
  process.exit(1)
}

console.log('\n===== RESPOSTA DA VIVANT =====')
console.log(data.text || 'Resposta vazia')
console.log('\nProvedor da síntese final:', data.provider)
console.log('Modelo da síntese final:', data.model)
console.log('Execuções:', data.executions)
console.log('Agentes:', data.agents)

if (groqCalls.length === 0 || !groqCalls.includes(200)) {
  console.error('\nFALHA: não foi confirmada uma resposta HTTP 200 do Groq.')
  process.exit(1)
}

console.log('\n===== SUCESSO =====')
console.log('A VIVANT chamou o Groq e recebeu resposta HTTP 200.')
