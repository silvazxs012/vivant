import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

export interface CompletedRunInput {
  workspaceId: string
  taskType: string
  provider: string
  model: string
  executions: number
  durationMs: number
}

export interface TaskOutcome {
  id: string
  workspaceId: string
  taskType: string
  provider: string
  model: string
  executions: number
  durationMs: number
  rating: number | null
  createdAt: string
  ratedAt: string | null
}

export class TaskOutcomeStore {
  private db: DatabaseSync

  constructor(path = join(process.cwd(), 'data', 'vivant.sqlite')) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS improvement_task_outcomes (
        workspace_id TEXT PRIMARY KEY,
        task_type TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        executions INTEGER NOT NULL CHECK (executions >= 0),
        duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
        rating INTEGER CHECK (rating IS NULL OR rating IN (1, 5)),
        created_at TEXT NOT NULL,
        rated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_task_outcomes_created
        ON improvement_task_outcomes(created_at);
    `)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS improvement_task_runs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        task_type TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        executions INTEGER NOT NULL CHECK (executions >= 0),
        duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
        rating INTEGER CHECK (rating IS NULL OR rating IN (1, 5)),
        created_at TEXT NOT NULL,
        rated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_task_runs_created
        ON improvement_task_runs(created_at);
      INSERT OR IGNORE INTO improvement_task_runs
        (id, workspace_id, task_type, provider, model, executions,
         duration_ms, rating, created_at, rated_at)
      SELECT 'legacy-' || workspace_id, workspace_id, task_type, provider,
        model, executions, duration_ms, rating, created_at, rated_at
      FROM improvement_task_outcomes;
    `)
  }

  recordCompletedRun(input: CompletedRunInput): TaskOutcome {
    if (!input.workspaceId.trim() || input.workspaceId.length > 128) {
      throw new Error('Identificador de execução inválido.')
    }
    if (!input.taskType.trim() || input.taskType.length > 80) {
      throw new Error('Tipo de tarefa inválido.')
    }
    if (!input.provider.trim() || input.provider.length > 80 ||
        !input.model.trim() || input.model.length > 160) {
      throw new Error('Identificação do modelo inválida.')
    }
    if (!Number.isInteger(input.executions) || input.executions < 0 ||
        !Number.isFinite(input.durationMs) || input.durationMs < 0) {
      throw new Error('Métricas de execução inválidas.')
    }

    const id = randomUUID()
    const createdAt = new Date().toISOString()
    this.db.prepare(`
      INSERT INTO improvement_task_runs
        (id, workspace_id, task_type, provider, model, executions,
         duration_ms, rating, created_at, rated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL)
    `).run(
      id, input.workspaceId, input.taskType, input.provider, input.model,
      input.executions, Math.floor(input.durationMs), createdAt
    )

    const outcome = this.get(id)
    if (!outcome) throw new Error('Não foi possível registrar a execução.')
    return outcome
  }

  rate(identifier: string, rating: 1 | 5): TaskOutcome {
    if (!identifier.trim() || identifier.length > 128) {
      throw new Error('Identificador de execução inválido.')
    }
    if (rating !== 1 && rating !== 5) {
      throw new Error('A avaliação deve ser 1 ou 5.')
    }

    const existing = this.get(identifier)
    if (!existing) throw new Error('Execução não encontrada.')
    const result = this.db.prepare(`
      UPDATE improvement_task_runs
      SET rating = ?, rated_at = ?
      WHERE id = ? AND rating IS NULL
    `).run(rating, new Date().toISOString(), existing.id)

    if (Number(result.changes) !== 1) {
      throw new Error('Esta execução já recebeu uma avaliação.')
    }
    return this.get(existing.id)!
  }

  get(identifier: string): TaskOutcome | null {
    const row = this.db.prepare(`
      SELECT * FROM improvement_task_runs
      WHERE id = ? OR workspace_id = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(identifier, identifier) as Record<string, unknown> | undefined
    return row ? this.fromRow(row) : null
  }

  list(limit = 50): TaskOutcome[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('O limite deve estar entre 1 e 100.')
    }
    const rows = this.db.prepare(`
      SELECT * FROM improvement_task_runs
      ORDER BY created_at DESC LIMIT ?
    `).all(limit) as Record<string, unknown>[]
    return rows.map(row => this.fromRow(row))
  }

  recommendProviders(taskType: string, minimumSamples = 5): string[] {
    if (!taskType.trim() || taskType.length > 80 ||
        !Number.isInteger(minimumSamples) || minimumSamples < 1 || minimumSamples > 100) {
      return []
    }
    const rows = this.db.prepare(`
      SELECT provider, COUNT(*) AS samples,
        AVG(rating) AS average_rating,
        AVG(duration_ms) AS average_duration
      FROM improvement_task_runs
      WHERE task_type = ? AND rating IS NOT NULL
      GROUP BY provider
      HAVING COUNT(*) >= ? AND AVG(rating) >= 3.0
      ORDER BY average_rating DESC, average_duration ASC, provider ASC
    `).all(taskType, minimumSamples) as Array<{ provider: string }>
    return rows.map(row => String(row.provider))
  }

  summary() {
    const row = this.db.prepare(`
      SELECT
        COUNT(*) AS total_runs,
        COUNT(rating) AS rated_runs,
        AVG(CASE WHEN rating IS NOT NULL THEN rating * 20 END) AS average_quality,
        AVG(duration_ms) AS average_latency_ms
      FROM improvement_task_runs
    `).get() as Record<string, unknown>
    return {
      totalRuns: Number(row.total_runs || 0),
      ratedRuns: Number(row.rated_runs || 0),
      averageQuality: row.average_quality === null ? null : Number(row.average_quality),
      averageLatencyMs: row.average_latency_ms === null ? null : Number(row.average_latency_ms)
    }
  }

  close(): void {
    this.db.close()
  }

  private fromRow(row: Record<string, unknown>): TaskOutcome {
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      taskType: String(row.task_type),
      provider: String(row.provider),
      model: String(row.model),
      executions: Number(row.executions),
      durationMs: Number(row.duration_ms),
      rating: row.rating === null ? null : Number(row.rating),
      createdAt: String(row.created_at),
      ratedAt: row.rated_at === null ? null : String(row.rated_at)
    }
  }
}

let instance: TaskOutcomeStore | undefined

export function getTaskOutcomeStore(): TaskOutcomeStore {
  instance ??= new TaskOutcomeStore()
  return instance
}
