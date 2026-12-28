import 'dotenv/config'
import { createProviderFromEnv } from '../src/providers/registry.js'

const provider = createProviderFromEnv()

if (!provider) {
  console.error('ERRO: Gemini não configurado. Verifique o .env.')
  process.exit(1)
}

console.log('Testando conexão com:', provider.name)
console.log('Modelo:', provider.model)

try {
  const result = await provider.generate({
    message: 'Responda somente: VIVANT conectada com sucesso.'
  })

  console.log('\nRESPOSTA:', result.text)
  console.log('\nCONEXÃO REAL APROVADA')
} catch (error) {
  console.error('\nFALHA:', error instanceof Error ? error.message : error)
  process.exit(1)
}
