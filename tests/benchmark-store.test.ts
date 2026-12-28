import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BenchmarkStore } from '../src/improvement/benchmark-store.js'

test('persists and lists benchmark run results', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    const run = {
      model: 'groq/test-model',
      startedAt: '2026-12-28T00:00:00.000Z',
      completedAt: '2026-12-28T00:00:01.000Z',
      results: [{
        caseId: 'case-1',
        category: 'reasoning' as const,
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

test('rejects inconsistent benchmark totals and invalid limits', () => {
  const store = new BenchmarkStore(':memory:')
  try {
    assert.throws(() => store.save({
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
