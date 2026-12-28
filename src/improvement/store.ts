import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  evaluateImprovement,
  type ImprovementDecision,
  type ImprovementMetrics
} from './evaluation.js'

export type ImprovementReviewStatus =
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'not_reviewable'

export interface ImprovementEvaluation {
  id: string
  label: string
  baseline: ImprovementMetrics
  candidate: ImprovementMetrics
  decision: ImprovementDecision
  status: ImprovementReviewStatus
  createdAt: string
  reviewedAt: string | null
}

export class ImprovementStore {
  private db: DatabaseSync

  constructor(path = join(process.cwd(), 'data', 'vivant.sqlite')) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS improvement_evaluations (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        baseline_json TEXT NOT NULL,
        candidate_json TEXT NOT NULL,
        decision_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (
          status IN ('pending_review', 'approved', 'rejected', 'not_reviewable')
        ),
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_improvement_status_created
        ON improvement_evaluations(status, created_at);
    `)
  }

  createEvaluation(
    label: string,
    baseline: ImprovementMetrics,
    candidate: ImprovementMetrics
  ): ImprovementEvaluation {
    const cleanLabel = label.trim()
    if (!cleanLabel || cleanLabel.length > 120) {
      throw new Error('O nome da avaliação deve ter entre 1 e 120 caracteres.')
    }

    const decision = evaluateImprovement(baseline, candidate)
    const status: ImprovementReviewStatus =
      decision.status === 'eligible_for_review'
        ? 'pending_review'
        : 'not_reviewable'
    const id = randomUUID()
    const createdAt = new Date().toISOString()

    this.db.prepare(`
      INSERT INTO improvement_evaluations
        (id, label, baseline_json, candidate_json, decision_json,
         status, created_at, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      id,
      cleanLabel,
      JSON.stringify(baseline),
      JSON.stringify(candidate),
      JSON.stringify(decision),
      status,
      createdAt
    )

    return {
      id,
      label: cleanLabel,
      baseline,
      candidate,
      decision,
      status,
      createdAt,
      reviewedAt: null
    }
  }

  list(options: {
    status?: ImprovementReviewStatus
    limit?: number
  } = {}): ImprovementEvaluation[] {
    const limit = options.limit ?? 50
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('O limite deve estar entre 1 e 100.')
    }

    const rows = options.status
      ? this.db.prepare(`
          SELECT * FROM improvement_evaluations
          WHERE status = ?
          ORDER BY created_at DESC LIMIT ?
        `).all(options.status, limit)
      : this.db.prepare(`
          SELECT * FROM improvement_evaluations
          ORDER BY created_at DESC LIMIT ?
        `).all(limit)

    return rows.map(row => this.fromRow(row as Record<string, unknown>))
  }

  review(
    id: string,
    action: 'approve' | 'reject'
  ): ImprovementEvaluation {
    const current = this.get(id)
    if (!current) throw new Error('Avaliação não encontrada.')
    if (current.status !== 'pending_review') {
      throw new Error('Somente avaliações pendentes podem ser revisadas.')
    }

    const status = action === 'approve' ? 'approved' : 'rejected'
    const reviewedAt = new Date().toISOString()
    const result = this.db.prepare(`
      UPDATE improvement_evaluations
      SET status = ?, reviewed_at = ?
      WHERE id = ? AND status = 'pending_review'
    `).run(status, reviewedAt, id)

    if (Number(result.changes) !== 1) {
      throw new Error('A avaliação já foi revisada.')
    }

    return { ...current, status, reviewedAt }
  }

  get(id: string): ImprovementEvaluation | null {
    const row = this.db.prepare(
      'SELECT * FROM improvement_evaluations WHERE id = ?'
    ).get(id) as Record<string, unknown> | undefined
    return row ? this.fromRow(row) : null
  }

  close(): void {
    this.db.close()
  }

  private fromRow(row: Record<string, unknown>): ImprovementEvaluation {
    return {
      id: String(row.id),
      label: String(row.label),
      baseline: JSON.parse(String(row.baseline_json)) as ImprovementMetrics,
      candidate: JSON.parse(String(row.candidate_json)) as ImprovementMetrics,
      decision: JSON.parse(String(row.decision_json)) as ImprovementDecision,
      status: String(row.status) as ImprovementReviewStatus,
      createdAt: String(row.created_at),
      reviewedAt: row.reviewed_at === null ? null : String(row.reviewed_at)
    }
  }
}

let instance: ImprovementStore | undefined

export function getImprovementStore(): ImprovementStore {
  instance ??= new ImprovementStore()
  return instance
}
