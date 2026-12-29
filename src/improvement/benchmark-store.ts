import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BenchmarkRun } from './benchmarks.js'

export interface StoredBenchmarkRun extends BenchmarkRun {
  id: string
}

export interface BenchmarkComparison {
  baselineId: string
  candidateId: string
  baselineModel: string
  candidateModel: string
  baselineScore: number
  candidateScore: number
  scoreDelta: number
  errorReductionPercent: number | null
  target50PercentReached: boolean
  baselineAverageDurationMs: number
  candidateAverageDurationMs: number
  latencyChangePercent: number | null
  cases: Array<{
    caseId: string
    category: BenchmarkRun['results'][number]['category']
    baselineScore: number
    candidateScore: number
    scoreDelta: number
    baselineDurationMs: number
    candidateDurationMs: number
    durationDeltaMs: number
  }>
}

export class BenchmarkStore {
  private db: DatabaseSync

  constructor(path = join(process.cwd(), 'data', 'vivant.sqlite')) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS improvement_benchmark_runs (
        id TEXT PRIMARY KEY,
        model TEXT NOT NULL,
        run_json TEXT NOT NULL,
        score REAL NOT NULL,
        passed INTEGER NOT NULL,
        failed INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_benchmark_created
        ON improvement_benchmark_runs(created_at);
    `)
  }

  save(run: BenchmarkRun): StoredBenchmarkRun {
    if (!run.model.trim() || !Number.isFinite(run.score) ||
        run.score < 0 || run.score > 100 ||
        !Number.isInteger(run.passed) || run.passed < 0 ||
        !Number.isInteger(run.failed) || run.failed < 0 ||
        run.passed + run.failed !== run.results.length) {
      throw new Error('Resultado de benchmark inválido.')
    }
    const id = randomUUID()
    this.db.prepare(`
      INSERT INTO improvement_benchmark_runs
        (id, model, run_json, score, passed, failed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, run.model, JSON.stringify(run), run.score, run.passed,
      run.failed, run.completedAt
    )
    return { id, ...run }
  }

  list(limit = 20): StoredBenchmarkRun[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new Error('O limite deve estar entre 1 e 50.')
    }
    const rows = this.db.prepare(`
      SELECT id, run_json FROM improvement_benchmark_runs
      ORDER BY created_at DESC LIMIT ?
    `).all(limit) as Array<{ id: string; run_json: string }>
    return rows.map(row => ({
      id: row.id,
      ...JSON.parse(row.run_json) as BenchmarkRun
    }))
  }

  compare(baselineId: string, candidateId: string): BenchmarkComparison {
    if (!baselineId.trim() || !candidateId.trim() || baselineId === candidateId) {
      throw new Error('Informe dois benchmarks diferentes.')
    }

    const load = (id: string): StoredBenchmarkRun | null => {
      const row = this.db.prepare(
        'SELECT id, run_json FROM improvement_benchmark_runs WHERE id = ?'
      ).get(id) as { id: string; run_json: string } | undefined
      if (!row) return null
      return { id: row.id, ...JSON.parse(row.run_json) as BenchmarkRun }
    }

    const baseline = load(baselineId)
    const candidate = load(candidateId)
    if (!baseline || !candidate) {
      throw new Error('Benchmark baseline ou candidato não encontrado.')
    }

    const baselineCases = new Map(baseline.results.map(item => [item.caseId, item]))
    const candidateCases = new Map(candidate.results.map(item => [item.caseId, item]))
    if (
      baselineCases.size === 0 ||
      baselineCases.size !== candidateCases.size ||
      [...baselineCases.keys()].some(id => !candidateCases.has(id))
    ) {
      throw new Error('Os benchmarks precisam conter exatamente os mesmos casos.')
    }

    const cases = [...baselineCases.entries()].map(([caseId, before]) => {
      const after = candidateCases.get(caseId)!
      if (
        before.category !== after.category ||
        !Number.isFinite(before.score) || before.score < 0 || before.score > 100 ||
        !Number.isFinite(after.score) || after.score < 0 || after.score > 100 ||
        !Number.isFinite(before.durationMs) || before.durationMs < 0 ||
        !Number.isFinite(after.durationMs) || after.durationMs < 0
      ) {
        throw new Error('Os resultados dos benchmarks contêm métricas inválidas.')
      }
      return {
        caseId,
        category: before.category,
        baselineScore: before.score,
        candidateScore: after.score,
        scoreDelta: after.score - before.score,
        baselineDurationMs: before.durationMs,
        candidateDurationMs: after.durationMs,
        durationDeltaMs: after.durationMs - before.durationMs
      }
    })

    const baselineScore = baseline.score
    const candidateScore = candidate.score
    const baselineError = 100 - baselineScore
    const candidateError = 100 - candidateScore
    const errorReductionPercent = baselineError > 0
      ? Math.round(((baselineError - candidateError) / baselineError) * 10000) / 100
      : null
    const baselineAverageDurationMs = cases.reduce(
      (sum, item) => sum + item.baselineDurationMs, 0
    ) / cases.length
    const candidateAverageDurationMs = cases.reduce(
      (sum, item) => sum + item.candidateDurationMs, 0
    ) / cases.length

    return {
      baselineId,
      candidateId,
      baselineModel: baseline.model,
      candidateModel: candidate.model,
      baselineScore,
      candidateScore,
      scoreDelta: candidateScore - baselineScore,
      errorReductionPercent,
      target50PercentReached: errorReductionPercent !== null && errorReductionPercent >= 50,
      baselineAverageDurationMs: Math.round(baselineAverageDurationMs),
      candidateAverageDurationMs: Math.round(candidateAverageDurationMs),
      latencyChangePercent: baselineAverageDurationMs > 0
        ? Math.round(((candidateAverageDurationMs - baselineAverageDurationMs) /
            baselineAverageDurationMs) * 10000) / 100
        : null,
      cases
    }
  }

  close(): void {
    this.db.close()
  }
}

let instance: BenchmarkStore | undefined

export function getBenchmarkStore(): BenchmarkStore {
  instance ??= new BenchmarkStore()
  return instance
}
