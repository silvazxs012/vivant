import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'

const base = process.env.CUSTOM_PROVIDER_BASE_URL?.trim().replace(/\/+$/, '')
const key = process.env.CUSTOM_PROVIDER_API_KEY?.trim()

if (!base || !key) {
  console.log('ERRO: configure a URL e a API KEY no .env.')
  process.exit(1)
}

let parsed
try {
  parsed = new URL(base)
} catch {
  console.log('ERRO: URL inválida.')
  process.exit(1)
}

if (!['https:', 'http:'].includes(parsed.protocol)) {
  console.log('ERRO: protocolo inválido.')
  process.exit(1)
}

async function request(path, options = {}) {
  return fetch(`${base}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...options.headers
    },
    signal: AbortSignal.timeout(20000)
  })
}

console.log('\n===== TESTE CUSTOM PROVIDER =====')
console.log('Base URL:', base)
console.log('\nConsultando catálogo...')

let response
let data

try {
  response = await request('/models')
  data = await response.json()
} catch (error) {
  console.log('FALHA:', error.message)
  process.exit(1)
}

console.log('HTTP:', response.status)

if (!response.ok) {
  console.log('ERRO:', data.error?.message || data.message || 'Falha')
  process.exit(1)
}

const models = data.data || data.models || []

if (!Array.isArray(models) || models.length === 0) {
  console.log('A API respondeu, mas não retornou modelos.')
  console.log('Formato recebido:', Object.keys(data).join(', '))
  process.exit(1)
}

console.log('\nCATÁLOGO APROVADO')
console.log('Quantidade:', models.length)

for (const model of models) {
  console.log('-', typeof model === 'string' ? model : model.id || model.name)
}

const rl = createInterface({ input: stdin, output: stdout })

try {
  const selected = (await rl.question('\nDigite o ID do modelo para testar (ou ENTER para sair): ')).trim()

  if (!selected) {
    console.log('Teste de geração não executado.')
    process.exit(0)
  }

  if (!models.some(m => (typeof m === 'string' ? m : m.id || m.name) === selected)) {
    console.log('ERRO: modelo não encontrado no catálogo.')
    process.exit(1)
  }

  const confirm = (await rl.question(
    'A geração pode consumir créditos. Digite SIM para autorizar: '
  )).trim()

  if (confirm !== 'SIM') {
    console.log('Geração cancelada.')
    process.exit(0)
  }

  console.log('\nTestando geração...')

  response = await request('/chat/completions', {
    method: 'POST',
    body: JSON.stringify({
      model: selected,
      messages: [
        { role: 'user', content: 'Responda apenas: VIVANT conectada.' }
      ],
      max_tokens: 40,
      temperature: 0
    })
  })

  data = await response.json()
  console.log('HTTP:', response.status)

  if (!response.ok) {
    console.log('ERRO:', data.error?.message || data.message || 'Falha')
    process.exitCode = 1
  } else {
    console.log('GERAÇÃO APROVADA')
    console.log('MODELO:', data.model || selected)
    console.log('RESPOSTA:', data.choices?.[0]?.message?.content || 'Resposta vazia')
  }
} finally {
  rl.close()
}
