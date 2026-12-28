import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TaskOutcomeStore } from '../src/improvement/outcomes.js'

test('records completed runs without storing prompt or response content', () => {
  const store = new TaskOutcomeStore(':memory:')
  try {
    const result = store.recordCompletedRun({
      workspaceId: 'run-1',
      taskType: 'research',
      provider: 'groq',
      model: 'test-model',
      executions: 3,
      durationMs: 1250
    })
    assert.equal(result.workspaceId, 'run-1')
    assert.equal(result.rating, null)
    assert.equal(store.summary().totalRuns, 1)
    assert.equal(store.summary().ratedRuns, 0)
  } finally {
    store.close()
  }
})

test('accepts one explicit positive or negative rating per run', () => {
  const store = new TaskOutcomeStore(':memory:')
  try {
    store.recordCompletedRun({
      workspaceId: 'run-2',
      taskType: 'reasoning',
      provider: 'openrouter',
      model: 'test-model',
      executions: 2,
      durationMs: 800
    })
    const rated = store.rate('run-2', 5)
    assert.equal(rated.rating, 5)
    assert.equal(store.summary().averageQuality, 100)
    assert.throws(() => store.rate('run-2', 1), /já recebeu/)
  } finally {
    store.close()
  }
})

test('rejects invalid ratings and unknown run identifiers', () => {
  const store = new TaskOutcomeStore(':memory:')
  try {
    assert.throws(() => store.rate('missing', 5), /não encontrada/)
    assert.throws(() => store.rate('missing', 3 as 1), /deve ser 1 ou 5/)
    assert.throws(() => store.recordCompletedRun({
      workspaceId: 'run-3',
      taskType: 'test',
      provider: 'groq',
      model: 'test-model',
      executions: -1,
      durationMs: 10
    }), /Métricas/)
  } finally {
    store.close()
  }
})
