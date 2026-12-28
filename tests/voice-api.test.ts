import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('voice generation API requires bearer authentication', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'voice-api-test-secret-key-with-32-characters'
  try {
    const response = await app.request('/api/media/voice/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Olá', voice: 'marin' })
    })
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('voice generation API rejects unsupported voice values', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'voice-api-test-secret-key-with-32-characters'
  try {
    const response = await app.request('/api/media/voice/generate', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: 'Olá', voice: 'not-a-voice' })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
