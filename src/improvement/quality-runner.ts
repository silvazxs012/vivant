import { randomUUID } from 'node:crypto'
import type { AIProvider } from '../providers/types.js'
import { QUALITY_BENCHMARKS, type QualityBenchmarkCase } from './quality-benchmark.js'

export interface QualityBenchmarkCaseResult {
  caseId: string
  dimension: QualityBenchmarkCase['dimension']
  difficulty: QualityBenchmarkCase['difficulty']
  status: 'completed' | 'failed' | 'incomplete'
  answer: string | null
  error: string | null
  durationMs: number
}

export interface QualityBenchmarkRun {
  id: string
  provider: string
  model: string
  startedAt: string
  completedAt: string
  evaluationStatus: 'awaiting-independent-semantic-review'
  score: null
  total: number
  expectedTotal: number
  unrun: number
  stoppedEarly: boolean
  stopReason: 'cancelled' | 'consecutive_failures' | null
  completed: number
  failed: number
  incomplete: number
  aborted: boolean
  results: QualityBenchmarkCaseResult[]
}

/**
 * Executes the frozen prompt set and preserves raw evidence.
 * It deliberately does not assign a quality score: semantic review is required.
 */
export async function runQualityBenchmark(
  provider: AIProvider,
  options: { signal?: AbortSignal; timeoutMs?: number; maxConsecutiveFailures?: number } = {}
): Promise<QualityBenchmarkRun> {
  if (!provider || typeof provider.generate !== 'function' ||
      typeof provider.name !== 'string' || !provider.name.trim() ||
      typeof provider.model !== 'string' || !provider.model.trim()) {
    throw new Error('Provedor de benchmark inválido.')
  }

  const timeoutMs = options.timeoutMs ?? 90000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300000) {
    throw new Error('Timeout deve estar entre 1000 e 300000 ms.')
  }

  const maxConsecutiveFailures = options.maxConsecutiveFailures ?? 3
  if (!Number.isInteger(maxConsecutiveFailures) || maxConsecutiveFailures < 1 || maxConsecutiveFailures > 10) {
    throw new Error('O limite de falhas consecutivas deve estar entre 1 e 10.')
  }

  const startedAt = new Date().toISOString()
  const results: QualityBenchmarkCaseResult[] = []
  let aborted = false
  let stoppedEarly = false
  let stopReason: QualityBenchmarkRun['stopReason'] = null
  let consecutiveFailures = 0

  for (const item of QUALITY_BENCHMARKS) {
    if (options.signal?.aborted) {
      aborted = true
      stopReason = 'cancelled'
      break
    }

    const controller = new AbortController()
    const onAbort = () => controller.abort()
    options.signal?.addEventListener('abort', onAbort, { once: true })
    if (options.signal?.aborted) onAbort()

    const start = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    let rejectAbort: (() => void) | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error(`Timeout após ${timeoutMs} ms.`))
      }, timeoutMs)
    })
    const cancelled = new Promise<never>((_, reject) => {
      rejectAbort = () => reject(new Error('Execução cancelada.'))
      options.signal?.addEventListener('abort', rejectAbort, { once: true })
      if (options.signal?.aborted) rejectAbort()
    })

    try {
      const generated = await Promise.race([
        provider.generate({
          message: item.prompt,
          timeoutMs,
          reasoningEffort: 'medium',
          signal: controller.signal
        }),
        timeout,
        cancelled
      ])
      const answer = generated.text.trim()
      results.push({
        caseId: item.id,
        dimension: item.dimension,
        difficulty: item.difficulty,
        status: !answer ? 'failed' : generated.incomplete ? 'incomplete' : 'completed',
        answer: answer || null,
        error: answer ? null : 'O provedor retornou resposta vazia.',
        durationMs: Date.now() - start
      })
      if (answer) consecutiveFailures = 0
      else consecutiveFailures++
      if (consecutiveFailures >= maxConsecutiveFailures) {
        stoppedEarly = true
        stopReason = 'consecutive_failures'
        break
      }
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : 'Falha desconhecida.'
      const wasAborted = options.signal?.aborted === true
      results.push({
        caseId: item.id,
        dimension: item.dimension,
        difficulty: item.difficulty,
        status: 'failed',
        answer: null,
        error: message,
        durationMs: Date.now() - start
      })
      if (wasAborted) {
        aborted = true
        stopReason = 'cancelled'
        break
      }
      consecutiveFailures++
      if (consecutiveFailures >= maxConsecutiveFailures) {
        stoppedEarly = true
        stopReason = 'consecutive_failures'
        break
      }
    } finally {
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      if (rejectAbort) options.signal?.removeEventListener('abort', rejectAbort)
    }
  }

  const completed = results.filter(item => item.status === 'completed').length
  const failed = results.filter(item => item.status === 'failed').length
  const incomplete = results.filter(item => item.status === 'incomplete').length

  return {
    id: randomUUID(),
    provider: provider.name,
    model: provider.model,
    startedAt,
    completedAt: new Date().toISOString(),
    evaluationStatus: 'awaiting-independent-semantic-review',
    score: null,
    total: results.length,
    expectedTotal: QUALITY_BENCHMARKS.length,
    unrun: QUALITY_BENCHMARKS.length - results.length,
    stoppedEarly,
    stopReason,
    completed,
    failed,
    incomplete,
    aborted,
    results
  }
}
