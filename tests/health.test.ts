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
