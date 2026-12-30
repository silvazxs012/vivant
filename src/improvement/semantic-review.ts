import {
  QUALITY_BENCHMARKS,
  type QualityDimension
} from './quality-benchmark.js'

export const SEMANTIC_CRITERIA = [
  'correctness',
  'adherence',
  'completeness',
  'evidenceAndHonesty',
  'clarityAndEfficiency'
] as const

export type SemanticCriterion = typeof SEMANTIC_CRITERIA[number]

export interface SemanticReview {
  runId: string
  caseId: string
  answerSha256: string
  reviewerId: string
  reviewerType: 'human'
  scores: Record<SemanticCriterion, number>
  criticalFailure: boolean
  rationale: string
  evidence: string
}

export interface DimensionCertification {
  dimension: QualityDimension
  casesReviewed: number
  expectedCases: number
  meanScore: number | null
  criticalFailures: number
  independentlyReviewedCases: number
  approved: boolean
  blockers: string[]
}

function validateReview(review: SemanticReview): void {
  if (
    !review || typeof review !== 'object' ||
    typeof review.runId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(review.runId) ||
    typeof review.caseId !== 'string' || !review.caseId.trim() ||
    typeof review.answerSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(review.answerSha256) ||
    typeof review.reviewerId !== 'string' || !/^[a-zA-Z0-9_.-]{2,80}$/.test(review.reviewerId) ||
    review.reviewerType !== 'human' ||
    typeof review.criticalFailure !== 'boolean' ||
    typeof review.rationale !== 'string' || review.rationale.trim().length < 10 ||
    typeof review.evidence !== 'string' || review.evidence.trim().length < 10 ||
    !review.scores || typeof review.scores !== 'object'
  ) {
    throw new Error('Registro de revisão semântica inválido.')
  }

  for (const criterion of SEMANTIC_CRITERIA) {
    const score = review.scores[criterion]
    if (!Number.isInteger(score) || score < 0 || score > 2) {
      throw new Error(`Nota inválida no critério ${criterion}; use 0, 1 ou 2.`)
    }
  }
}

export function certifySemanticReviews(
  reviews: readonly SemanticReview[],
  minimumReviewersPerCase = 2
): DimensionCertification[] {
  if (!Array.isArray(reviews)) throw new Error('As revisões devem ser uma lista.')
  if (!Number.isInteger(minimumReviewersPerCase) ||
      minimumReviewersPerCase < 2 || minimumReviewersPerCase > 5) {
    throw new Error('São necessários entre 2 e 5 revisores independentes por caso.')
  }

  const cases = new Map(QUALITY_BENCHMARKS.map(item => [item.id, item]))
  const seen = new Set<string>()
  const runIds = new Set<string>()
  const grouped = new Map<string, SemanticReview[]>()

  for (const review of reviews) {
    validateReview(review)
    if (!cases.has(review.caseId)) {
      throw new Error(`Caso de benchmark desconhecido: ${review.caseId}`)
    }
    runIds.add(review.runId)
    const key = `${review.caseId}\u0000${review.reviewerId}`
    if (seen.has(key)) throw new Error('Revisor duplicado para o mesmo caso.')
    seen.add(key)
    const group = grouped.get(review.caseId) || []
    group.push(review)
    grouped.set(review.caseId, group)
  }

  if (runIds.size > 1) throw new Error('As revisões devem pertencer a uma única execução de benchmark.')

  const dimensions = [...new Set(QUALITY_BENCHMARKS.map(item => item.dimension))]
  return dimensions.map(dimension => {
    const dimensionCases = QUALITY_BENCHMARKS.filter(item => item.dimension === dimension)
    const blockers: string[] = []
    const caseScores: number[] = []
    let criticalFailures = 0
    let independentlyReviewedCases = 0

    for (const item of dimensionCases) {
      const caseReviews = grouped.get(item.id) || []
      const reviewers = new Set(caseReviews.map(review => review.reviewerId))
      if (reviewers.size < minimumReviewersPerCase) {
        blockers.push(`${item.id}: precisa de ${minimumReviewersPerCase} revisores distintos`)
        continue
      }
      independentlyReviewedCases++

      const scores = caseReviews.map(review =>
        SEMANTIC_CRITERIA.reduce((sum, criterion) => sum + review.scores[criterion], 0)
      )
      caseScores.push(scores.reduce((sum, score) => sum + score, 0) / scores.length)

      if (caseReviews.some(review => review.criticalFailure)) {
        criticalFailures++
      }
    }

    const meanScore = caseScores.length
      ? Math.round((caseScores.reduce((sum, score) => sum + score, 0) / caseScores.length) * 100) / 100
      : null

    if (dimensionCases.length !== 20) blockers.push('A dimensão não contém exatamente 20 casos congelados.')
    if (caseScores.length !== dimensionCases.length) blockers.push('Há casos sem revisão independente completa.')
    if (meanScore === null || meanScore < 9) blockers.push('A média semântica é inferior a 9/10.')
    if (criticalFailures > 0) blockers.push('Há pelo menos uma falha crítica.')

    return {
      dimension,
      casesReviewed: caseScores.length,
      expectedCases: dimensionCases.length,
      meanScore,
      criticalFailures,
      independentlyReviewedCases,
      approved: blockers.length === 0,
      blockers
    }
  })
}
