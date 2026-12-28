import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('workspace history requires the configured bearer token', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'h'.repeat(40)
  try {
    const response = await app.request('/api/workspaces')
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
