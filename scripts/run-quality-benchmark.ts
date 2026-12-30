import 'dotenv/config'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createProviderFromEnv } from '../src/providers/registry.js'
import { runQualityBenchmark } from '../src/improvement/quality-runner.js'

const provider = createProviderFromEnv()
if (!provider) {
  throw new Error(
    'Nenhum provedor selecionado. Configure VIVANT_PROVIDER e as credenciais/opt-ins correspondentes.'
  )
}

const controller = new AbortController()
process.once('SIGINT', () => controller.abort())
process.once('SIGTERM', () => controller.abort())

console.log(`Executando 140 casos com ${provider.name}/${provider.model}. Isso pode levar alguns minutos e consumir créditos do provedor.`)
const result = await runQualityBenchmark(provider, { signal: controller.signal })
await mkdir('reports', { recursive: true })
const reportPath = join('reports', `quality-${result.id}.json`)
await writeFile(reportPath, JSON.stringify(result, null, 2) + '\n', { mode: 0o600 })

console.log(JSON.stringify({
  reportPath,
  provider: result.provider,
  model: result.model,
  total: result.total,
  expectedTotal: result.expectedTotal,
  unrun: result.unrun,
  stoppedEarly: result.stoppedEarly,
  stopReason: result.stopReason,
  completed: result.completed,
  failed: result.failed,
  incomplete: result.incomplete,
  aborted: result.aborted,
  score: result.score,
  evaluationStatus: result.evaluationStatus
}, null, 2))

if (result.aborted || result.stoppedEarly || result.failed > 0 || result.incomplete > 0) {
  process.exitCode = 1
}
