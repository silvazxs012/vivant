import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('VIVANT responde na rota principal', async () => {
  const response = await app.request('/')
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.equal(data.name, 'VIVANT')
})

test('VIVANT possui verificação de saúde', async () => {
  const response = await app.request('/api/health')
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.equal(data.status, 'ok')
})


test('rota de chat exige bearer token quando configurado', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'x'.repeat(40)
  try {
    const denied = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'teste' })
    })
    assert.equal(denied.status, 401)

    const allowed = await app.request('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ message: 'teste' })
    })
    assert.notEqual(allowed.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
