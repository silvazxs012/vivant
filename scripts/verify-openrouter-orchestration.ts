import { loadEnvFile } from 'node:process'

loadEnvFile('.env')

if (!process.env.OPENROUTER_API_KEY) {
  console.error('ERRO: chave OpenRouter ausente.')
  process.exit(1)
}

// Isola o teste: somente OpenRouter ficará disponível.
process.env.GEMINI_API_KEY = ''
process.env.GROQ_API_KEY = ''
process.env.DEEPSEEK_API_KEY = ''
process.env.QWEN_API_KEY = ''
process.env.MISTRAL_API_KEY = ''
process.env.OPENAI_COMPATIBLE_API_KEY = ''

const originalFetch = globalThis.fetch.bind(globalThis)
const calls: number[] = []

globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url

  const response = await originalFetch(input, init)

  if (url.includes('openrouter.ai/api/v1')) {
    calls.push(response.status)
  }

  return response
}

const { app } = await import('../src/app.js')

console.log('===== TESTE DA ORQUESTRAÇÃO COM OPENROUTER =====')

const modelsResponse = await app.request('/api/models')
const models = await modelsResponse.json() as {
  providers?: Array<{ name: string; model: string }>
}

console.log('Provedores disponíveis:', models.providers)

if (!models.providers?.some(p => p.name === 'openrouter')) {
  console.error('FALHA: OpenRouter não foi registrado.')
  process.exit(1)
}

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
    message: 'Escreva uma função TypeScript chamada multiplicar que receba dois números e retorne o produto deles.'
  })
})

const data = await response.json() as {
  text?: string
  error?: string
  provider?: string
  model?: string
  executions?: number
  agents?: string[]
}

console.log('HTTP da VIVANT:', response.status)
console.log('Chamadas ao OpenRouter:', calls.length)
console.log('Status das chamadas:', calls)
console.log('Resposta:', data.text || data.error || 'Vazia')
console.log('Provedor final:', data.provider)
console.log('Modelo final:', data.model)
console.log('Execuções:', data.executions)
console.log('Agentes:', data.agents)

if (!response.ok || !calls.length ||
    calls.some(status => status !== 200) ||
    !data.text?.trim()) {
  console.error('FALHA: teste integrado não aprovado.')
  process.exit(1)
}

console.log('\nSUCESSO: OpenRouter executou a tarefa na orquestração!')
