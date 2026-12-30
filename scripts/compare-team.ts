import 'dotenv/config'
import { mkdir, writeFile } from 'node:fs/promises'
import { createProvidersFromEnv } from '../src/providers/registry.js'
import { runQualityBenchmark } from '../src/improvement/quality-runner.js'
import { benchmarkTeam } from '../src/improvement/benchmark-team.js'
import { QUALITY_BENCHMARKS } from '../src/improvement/quality-benchmark.js'

const names = (process.env.VIVANT_COMPARE_PROVIDERS || '').split(',').map(x => x.trim())
const cap = Number(process.env.VIVANT_COMPARE_MAX_CALLS)
if (process.env.VIVANT_COMPARE_CONFIRMED !== 'true' || !names[0] ||
    new Set(names).size !== names.length || !Number.isSafeInteger(cap) || cap <= QUALITY_BENCHMARKS.length) {
  throw new Error('Confirme o comparativo, selecione provedores e defina limite total superior ao tamanho da referência.')
}
const available = createProvidersFromEnv()
const providers = names.map(name => {
  const selected = available.find(p => p.name === name)
  if (!selected) throw new Error('Provedor solicitado indisponível.')
  return selected
})
const controller = new AbortController()
process.once('SIGINT', () => controller.abort())
process.once('SIGTERM', () => controller.abort())
const options = { signal: controller.signal }
await mkdir('reports', { recursive: true })
const save = async (id: string, data: unknown) =>
  writeFile('reports/quality-' + id + '.json', JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
const first = providers[0]
const baseline = await runQualityBenchmark({
  name: first.name, model: first.model,
  generate: opts => first.generate({ ...opts, cacheable: false })
}, options)
await save(baseline.id, baseline)
console.log('Referência', baseline.id)
if (baseline.completed !== baseline.expectedTotal || controller.signal.aborted) {
  throw new Error('Referência incompleta. Equipe não acionada.')
}
const candidate = benchmarkTeam(providers, cap - baseline.total)
const team = await runQualityBenchmark(candidate.team, options)
await save(team.id, team)
await save(team.id + '-comparison', {
  baseline: baseline.id, candidate: team.id, cap, invocations: baseline.total + candidate.calls,
  pairs: team.results.map((r, i) => ({
    caseId: r.caseId, baselineMs: baseline.results[i].durationMs, teamMs: r.durationMs,
    ...candidate.traces[i]
  }))
})
console.log('Equipe', team.id, 'Avaliação humana pendente.')
if (team.completed !== team.expectedTotal) process.exitCode = 1
