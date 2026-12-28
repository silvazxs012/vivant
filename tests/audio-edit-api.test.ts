import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('audio editing API requires bearer authentication', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'audio-edit-api-test-secret-key-32-characters'
  try {
    const response = await app.request('/api/media/audio/edit', {
      method: 'POST',
      body: new FormData()
    })
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('audio editing API rejects unsupported uploads and invalid edit data', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'audio-edit-api-test-secret-key-32-characters'
  try {
    const form = new FormData()
    form.append('file', new File(['not audio'], 'bad.txt', { type: 'text/plain' }))
    form.append('edit', JSON.stringify({ operation: 'convert' }))
    const response = await app.request('/api/media/audio/edit', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` },
      body: form
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
