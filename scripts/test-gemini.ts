import 'dotenv/config'
import { GeminiProvider } from '../src/providers/gemini.js'

const apiKey = process.env.GEMINI_API_KEY?.trim()
const model = process.env.GEMINI_MODEL?.trim()

if (!apiKey || !model) {
  console.error('ERRO: configure GEMINI_API_KEY e GEMINI_MODEL no .env.')
  process.exit(1)
}

const provider = new GeminiProvider(apiKey, model)

console.log('Testando conexão com:', provider.name)
console.log('Modelo:', provider.model)

try {
  const result = await provider.generate({
    message: 'Responda somente: VIVANT conectada com sucesso.'
  })

  console.log('\nRESPOSTA:', result.text)
  console.log('\nCONEXÃO REAL COM GEMINI APROVADA')
} catch (error) {
  console.error('\nFALHA:', error instanceof Error ? error.message : error)
  process.exit(1)
}
