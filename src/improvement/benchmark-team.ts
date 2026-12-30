import type { AIProvider } from '../providers/types.js'
import { ProviderHealthRegistry } from '../providers/health.js'
import { runOrchestration } from '../orchestrator/index.js'

export function benchmarkTeam(providers: AIProvider[], limit: number) {
  if (!providers.length || new Set(providers.map(p => p.name)).size !== providers.length ||
      !Number.isSafeInteger(limit) || limit < 1) throw new Error('Equipe ou limite inválido.')
  let calls = 0
  const traces: Array<{ agents: string[], attempts: Array<{ provider: string, model: string, ok: boolean }> }> = []
  const team: AIProvider = {
    name: 'vivant-team',
    model: providers.map(p => p.name + '/' + p.model).join('+'),
    async generate({ message, signal }) {
      signal?.throwIfAborted()
      const trace: typeof traces[number] = { agents: [], attempts: [] }
      traces.push(trace)
      const candidates = providers.map((p): AIProvider => ({
        name: p.name, model: p.model,
        async generate(options) {
          signal?.throwIfAborted()
          options.signal?.throwIfAborted()
          if (calls >= limit) throw new Error('Limite global de chamadas atingido.')
          calls++
          const attempt = { provider: p.name, model: p.model, ok: false }
          trace.attempts.push(attempt)
          const result = await p.generate({ ...options, cacheable: false })
          attempt.provider = result.provider
          attempt.model = result.model
          attempt.ok = Boolean(result.text.trim()) && !result.incomplete
          return result
        }
      }))
      const result = await runOrchestration(candidates, message, undefined, undefined,
        undefined, undefined, signal, new ProviderHealthRegistry(), 'benchmark')
      trace.agents = result.agents
      return { text: result.text, provider: result.provider, model: result.model,
        incomplete: result.executions !== result.plan.length }
    }
  }
  return { team, traces, get calls() { return calls } }
}
