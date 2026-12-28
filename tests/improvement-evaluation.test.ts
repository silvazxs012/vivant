import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluateImprovement,
  type ImprovementMetrics
} from '../src/improvement/evaluation.js'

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
  evaluatedTasks: 30
}

test('candidate with measurable gain becomes eligible for review only', () => {
  const result = evaluateImprovement(baseline, candidate)
  assert.equal(result.status, 'eligible_for_review')
  if (result.status === 'eligible_for_review') assert.equal(result.qualityGain, 5)
})

test('candidate with too few tasks needs more evidence', () => {
  const result = evaluateImprovement(baseline, { ...candidate, evaluatedTasks: 3 })
  assert.equal(result.status, 'insufficient_data')
})

test('safety violations always reject a candidate', () => {
  const result = evaluateImprovement(baseline, { ...candidate, safetyViolations: 1 })
  assert.equal(result.status, 'rejected')
})

test('privacy violations always reject a candidate', () => {
  const result = evaluateImprovement(baseline, { ...candidate, privacyViolations: 1 })
  assert.equal(result.status, 'rejected')
})

test('excessive cost rejects a candidate', () => {
  const result = evaluateImprovement(baseline, { ...candidate, costPerTask: 0.04 })
  assert.equal(result.status, 'rejected')
})

test('invalid metrics reject a candidate', () => {
  const result = evaluateImprovement(baseline, { ...candidate, quality: 101 })
  assert.equal(result.status, 'rejected')
})

test('insufficient quality gain rejects a candidate', () => {
  const result = evaluateImprovement(baseline, { ...candidate, quality: 71 })
  assert.equal(result.status, 'rejected')
})
