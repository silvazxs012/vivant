import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('benchmark API requires the configured bearer token', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'b'.repeat(40)
  try {
    const response = await app.request('/api/improvements/benchmarks')
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('benchmark execution is protected before reaching paid providers', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'c'.repeat(40)
  try {
    const response = await app.request('/api/improvements/benchmarks/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true })
    })
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('benchmark execution requires explicit confirmation', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'b'.repeat(40)
  try {
    const response = await app.request('/api/improvements/benchmarks/run', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ confirm: false })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})


test('benchmark comparison API is protected by the same bearer boundary', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'd'.repeat(40)
  try {
    const response = await app.request('/api/improvements/benchmarks/compare?baselineId=a&candidateId=b')
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
