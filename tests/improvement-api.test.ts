import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('improvement review API requires the configured bearer token', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'k'.repeat(40)
  try {
    const response = await app.request('/api/improvements')
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('improvement review API rejects malformed evaluation payloads', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'k'.repeat(40)
  try {
    const response = await app.request('/api/improvements/evaluations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ label: 'incompleto' })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
