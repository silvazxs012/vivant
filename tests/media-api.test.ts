import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('image editing API requires the bearer key', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'media-image-edit-test-secret-key-32'
  try {
    const response = await app.request('/api/media/images/edit', {
      method: 'POST',
      body: new FormData()
    })
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('image editing API rejects invalid upload forms', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'media-image-edit-test-secret-key-32'
  try {
    const form = new FormData()
    form.append('file', new File(['not an image'], 'invalid.txt', { type: 'text/plain' }))
    form.append('prompt', 'Edit this image.')
    const response = await app.request('/api/media/images/edit', {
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

test('audio analysis API requires authentication and rejects invalid uploads', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'media-audio-test-secret-key-32-strong'
  try {
    const unauthorized = await app.request('/api/media/analyze/audio', {
      method: 'POST',
      body: new FormData()
    })
    assert.equal(unauthorized.status, 401)

    const form = new FormData()
    form.append('file', new File(['not audio'], 'invalid.txt', { type: 'text/plain' }))
    form.append('prompt', 'Transcreva.')
    const response = await app.request('/api/media/analyze/audio', {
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
