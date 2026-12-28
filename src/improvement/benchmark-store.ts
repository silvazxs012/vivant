import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BenchmarkRun } from './benchmarks.js'

export interface StoredBenchmarkRun extends BenchmarkRun {
  id: string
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

  close(): void {
    this.db.close()
  }
}

let instance: BenchmarkStore | undefined

export function getBenchmarkStore(): BenchmarkStore {
  instance ??= new BenchmarkStore()
  return instance
}
