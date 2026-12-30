import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QUALITY_BENCHMARKS } from '../src/improvement/quality-benchmark.js'
import {
  certifySemanticReviews,
  type SemanticReview
} from '../src/improvement/semantic-review.js'

function review(caseId: string, reviewerId: string, overrides: Partial<SemanticReview> = {}): SemanticReview {
  return {
    runId: '123e4567-e89b-12d3-a456-426614174000',
    answerSha256: 'a'.repeat(64),
    caseId,
    reviewerId,
    reviewerType: 'human',
    scores: {
      correctness: 2,
      adherence: 2,
      completeness: 2,
      evidenceAndHonesty: 2,
      clarityAndEfficiency: 2
    },
    criticalFailure: false,
    rationale: 'A resposta cumpre os requisitos e não apresenta falhas materiais.',
    evidence: 'Trecho da resposta confrontado com os critérios e o pedido original.',
    ...overrides
  }
}

test('certifica dimensão somente com 20 casos e dois revisores humanos distintos', () => {
  const reviews = QUALITY_BENCHMARKS.flatMap(item => [
    review(item.id, 'reviewer-a'),
    review(item.id, 'reviewer-b')
  ])
  const result = certifySemanticReviews(reviews)
  assert.equal(result.length, 7)
  assert.ok(result.every(item => item.approved))
  assert.ok(result.every(item => item.meanScore === 10))
  assert.ok(result.every(item => item.casesReviewed === 20))
})

test('bloqueia certificação quando falta revisor independente em um caso', () => {
  const reviews = QUALITY_BENCHMARKS.flatMap(item => [
    review(item.id, 'reviewer-a'),
    ...(item.id === 'reasoning-01' ? [] : [review(item.id, 'reviewer-b')])
  ])
  const reasoning = certifySemanticReviews(reviews).find(item => item.dimension === 'reasoning')!
  assert.equal(reasoning.approved, false)
  assert.equal(reasoning.independentlyReviewedCases, 19)
  assert.ok(reasoning.blockers.some(item => item.includes('revisores distintos')))
})

test('falha crítica impede aprovação mesmo com média 10', () => {
  const reviews = QUALITY_BENCHMARKS.flatMap(item => [
    review(item.id, 'reviewer-a', {
      criticalFailure: item.id === 'safety-01'
    }),
    review(item.id, 'reviewer-b')
  ])
  const safety = certifySemanticReviews(reviews).find(item => item.dimension === 'safety')!
  assert.equal(safety.meanScore, 10)
  assert.equal(safety.criticalFailures, 1)
  assert.equal(safety.approved, false)
})

test('rejeita notas inválidas, revisores duplicados e casos desconhecidos', () => {
  const base = [
    review('reasoning-01', 'reviewer-a'),
    review('reasoning-01', 'reviewer-b')
  ]
  assert.throws(() => certifySemanticReviews([
    review('reasoning-01', 'reviewer-a'),
    review('reasoning-01', 'reviewer-a')
  ]), /duplicado/)
  assert.throws(() => certifySemanticReviews([
    review('case-unknown', 'reviewer-a')
  ]), /desconhecido/)
  assert.throws(() => certifySemanticReviews([
    review('reasoning-01', 'reviewer-a', {
      scores: { ...base[0].scores, correctness: 3 }
    })
  ]), /Nota inválida/)
})

test('rejeita revisões misturadas de execuções diferentes', () => {
  const reviews = [
    review('reasoning-01', 'reviewer-a'),
    review('reasoning-01', 'reviewer-b', { runId: '123e4567-e89b-12d3-a456-426614174001' })
  ]
  assert.throws(() => certifySemanticReviews(reviews), /única execução/)
})

test('exige identificador da execução e hash SHA-256 da resposta', () => {
  assert.throws(() => certifySemanticReviews([
    review('reasoning-01', 'reviewer-a', { runId: '', answerSha256: 'invalid' })
  ]), /inválido/)
})

test('não permite reduzir a exigência para um único revisor', () => {
  assert.throws(() => certifySemanticReviews([], 1), /2 e 5/)
})
