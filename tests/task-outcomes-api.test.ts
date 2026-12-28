import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('task outcome telemetry requires the configured bearer token', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 't'.repeat(40)
  try {
    const response = await app.request('/api/improvements/outcomes')
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('task outcome feedback rejects ratings outside the explicit scale', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 't'.repeat(40)
  try {
    const response = await app.request('/api/improvements/outcomes/run-1/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ rating: 3 })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
