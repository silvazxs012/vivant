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

test('records separate feedback outcomes for multiple turns in one workspace', () => {
  const store = new TaskOutcomeStore(':memory:')
  try {
    const first = store.recordCompletedRun({
      workspaceId: 'shared-workspace',
      taskType: 'reasoning',
      provider: 'groq',
      model: 'model-a',
      executions: 2,
      durationMs: 500
    })
    const second = store.recordCompletedRun({
      workspaceId: 'shared-workspace',
      taskType: 'writing',
      provider: 'groq',
      model: 'model-a',
      executions: 1,
      durationMs: 300
    })
    assert.notEqual(first.id, second.id)
    assert.equal(store.list().length, 2)
    assert.equal(store.rate(first.id, 5).rating, 5)
    assert.equal(store.rate(second.id, 1).rating, 1)
    assert.equal(store.summary().ratedRuns, 2)
    assert.equal(store.summary().averageQuality, 60)
  } finally {
    store.close()
  }
})


test('aprende a priorizar provedores com feedback explícito e amostra mínima', () => {
  const store = new TaskOutcomeStore(':memory:')
  try {
    for (let index = 0; index < 5; index++) {
      const good = store.recordCompletedRun({
        workspaceId: 'good-' + index,
        taskType: 'research',
        provider: 'openrouter',
        model: 'model-good',
        executions: 1,
        durationMs: 900 - index * 10
      })
      store.rate(good.id, 5)
      const poor = store.recordCompletedRun({
        workspaceId: 'poor-' + index,
        taskType: 'research',
        provider: 'groq',
        model: 'model-poor',
        executions: 1,
        durationMs: 300
      })
      store.rate(poor.id, 1)
    }
    assert.deepEqual(store.recommendProviders('research'), ['openrouter'])
    assert.deepEqual(store.recommendProviders('programming'), [])
    assert.deepEqual(store.recommendProviders('research', 6), [])
  } finally {
    store.close()
  }
})
