import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCollaborativeContext } from '../src/orchestrator/index.js'

test('large first contribution preserves later audit and small findings', () => {
  const inputs = new Map([['coding', 'x'.repeat(50000)], ['research', 'source'], ['audit', 'check this']])
  const result = buildCollaborativeContext('task', inputs, 300)
  assert.match(result, /source/)
  assert.match(result, /check this/)
  assert.ok(result.indexOf('coding') < result.indexOf('audit'))
  assert.ok(result.length < 700)
  assert.equal(buildCollaborativeContext('task', inputs, 0), 'task')
})
