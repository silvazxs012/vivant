import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BenchmarkStore } from '../src/improvement/benchmark-store.js'
import type { BenchmarkRun, BenchmarkResult } from '../src/improvement/benchmarks.js'

test('persists and lists benchmark run results', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    const run: BenchmarkRun = {
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'groq/test-model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:01.000Z',
      results: [{
        caseId: 'case-1',
        scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'reasoning' as const,
        score: 100,
        passed: true,
        missingConcepts: [],
        forbiddenClaims: [],
        durationMs: 100
      }],
      score: 100,
      passed: 1,
      failed: 0
    }
    const saved = store.save(run)
    assert.ok(saved.id)
    assert.equal(store.list()[0].model, run.model)
    assert.equal(store.list()[0].results[0].score, 100)
  } finally {
    store.close()
  }
})

test('rejects inconsistent totals, malformed timestamps and invalid limits', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    assert.throws(() => store.save({
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'model',
      startedAt: 'x',
      completedAt: 'y',
      results: [],
      score: 50,
      passed: 1,
      failed: 0
    }), /inválido/)
    assert.throws(() => store.list(0), /limite/)
  } finally {
    store.close()
  }
})

test('rejects aggregate scores that do not match individual case scores', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    assert.throws(() => store.save({
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:01.000Z',
      results: [
        { caseId: 'a', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'reasoning', score: 80, passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 10 },
        { caseId: 'b', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'writing', score: 80, passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 10 }
      ],
      score: 99,
      passed: 0,
      failed: 2
    }), /totais/)
  } finally {
    store.close()
  }
})

test('rejects duplicate case IDs and inconsistent pass flags', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    const duplicate: BenchmarkResult = {
      caseId: 'same', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'reasoning' as const, score: 80,
      passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 10
    }
    assert.throws(() => store.save({
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:01.000Z',
      results: [duplicate, { ...duplicate }],
      score: 80, passed: 0, failed: 2
    }), /inválido/)
    assert.throws(() => store.save({
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:01.000Z',
      results: [{
        caseId: 'case-1', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'reasoning', score: 100,
        passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 10
      }],
      score: 100, passed: 0, failed: 1
    }), /inválido/)
  } finally {
    store.close()
  }
})

test('compares paired benchmark runs and calculates 50 percent error reduction', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    const baseline = store.save({
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'baseline-model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:02.000Z',
      results: [
        { caseId: 'reasoning-1', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'reasoning', score: 80, passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 1000 },
        { caseId: 'writing-1', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'writing', score: 80, passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 800 }
      ],
      score: 80, passed: 0, failed: 2
    })
    const candidate = store.save({
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'candidate-model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:01.000Z',
      results: [
        { caseId: 'writing-1', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'writing', score: 90, passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 600 },
        { caseId: 'reasoning-1', scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'reasoning', score: 90, passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 400 }
      ],
      score: 90, passed: 0, failed: 2
    })

    const comparison = store.compare(baseline.id, candidate.id)
    assert.equal(comparison.scoreDelta, 10)
    assert.equal(comparison.errorReductionPercent, 50)
    assert.equal(comparison.target50PercentReached, true)
    assert.equal(comparison.baselineAverageDurationMs, 900)
    assert.equal(comparison.candidateAverageDurationMs, 500)
    assert.equal(comparison.cases.length, 2)
  } finally {
    store.close()
  }
})

test('benchmark comparison rejects runs with different case sets', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    const create = (caseId: string) => store.save({
      scoreType: 'deterministic-checklist',

      semanticReviewRequired: true,
      model: 'model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:01.000Z',
      results: [{
        caseId, scoreType: 'deterministic-checklist', semanticReviewRequired: true, category: 'reasoning' as const, score: 80,
        passed: false, missingConcepts: [], forbiddenClaims: [], durationMs: 100
      }],
      score: 80, passed: 0, failed: 1
    })
    const baseline = create('case-a')
    const candidate = create('case-b')
    assert.throws(
      () => store.compare(baseline.id, candidate.id),
      /mesmos casos/
    )
  } finally {
    store.close()
  }
})
