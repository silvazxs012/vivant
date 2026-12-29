import test from 'node:test'
import assert from 'node:assert/strict'
import { ImprovementStore } from '../src/improvement/store.js'
import type { ImprovementMetrics } from '../src/improvement/evaluation.js'

const baseline: ImprovementMetrics = {
  quality: 70,
  safetyViolations: 0,
  privacyViolations: 0,
  costPerTask: 0.02,
  latencyMs: 1000,
  evaluatedTasks: 100
}

const candidate: ImprovementMetrics = {
  quality: 75,
  safetyViolations: 0,
  privacyViolations: 0,
  costPerTask: 0.022,
  latencyMs: 1100,
  evaluatedTasks: 100
}

test('stores eligible evaluations as pending human review', () => {
  const store = new ImprovementStore(':memory:')
  try {
    const item = store.createEvaluation('Modelo candidato A', baseline, candidate)
    assert.equal(item.status, 'pending_review')
    assert.equal(item.decision.status, 'eligible_for_review')
    assert.equal(store.get(item.id)?.label, 'Modelo candidato A')
    assert.equal(store.list({ status: 'pending_review' }).length, 1)
  } finally {
    store.close()
  }
})

test('stores rejected candidates without making them reviewable', () => {
  const store = new ImprovementStore(':memory:')
  try {
    const item = store.createEvaluation(
      'Candidato inseguro',
      baseline,
      { ...candidate, safetyViolations: 1 }
    )
    assert.equal(item.status, 'not_reviewable')
    assert.equal(store.list({ status: 'pending_review' }).length, 0)
  } finally {
    store.close()
  }
})

test('approval records a human decision but does not activate a candidate', () => {
  const store = new ImprovementStore(':memory:')
  try {
    const item = store.createEvaluation('Candidato aprovado', baseline, candidate)
    const reviewed = store.review(item.id, 'approve')
    assert.equal(reviewed.status, 'approved')
    assert.ok(reviewed.reviewedAt)
    assert.equal(store.get(item.id)?.status, 'approved')
  } finally {
    store.close()
  }
})

test('rejected reviews cannot be approved later', () => {
  const store = new ImprovementStore(':memory:')
  try {
    const item = store.createEvaluation('Candidato', baseline, candidate)
    store.review(item.id, 'reject')
    assert.throws(() => store.review(item.id, 'approve'), /pendentes/)
  } finally {
    store.close()
  }
})

test('invalid labels and limits are rejected', () => {
  const store = new ImprovementStore(':memory:')
  try {
    assert.throws(() => store.createEvaluation('  ', baseline, candidate))
    assert.throws(() => store.list({ limit: 101 }))
  } finally {
    store.close()
  }
})
