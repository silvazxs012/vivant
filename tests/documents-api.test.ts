import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('document creation API requires bearer authentication', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'documents-api-test-secret-key-with-32-chars'
  try {
    const response = await app.request('/api/documents/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Teste', content: 'Texto', format: 'pdf' })
    })
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('document creation API rejects invalid and unexpected fields', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'documents-api-test-secret-key-with-32-chars'
  try {
    const response = await app.request('/api/documents/create', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ title: 'Teste', content: 'Texto', format: 'pdf', path: '/tmp/unsafe' })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
