import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('video generation API requires bearer authentication', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'video-generation-test-secret-32-characters'
  try {
    const response = await app.request('/api/media/video/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'A quiet ocean at sunrise' })
    })
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('video edit API rejects invalid uploads before invoking FFmpeg', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'video-edit-test-secret-32-characters-long'
  try {
    const form = new FormData()
    form.append('file', new File(['not video'], 'bad.txt', { type: 'text/plain' }))
    form.append('edit', JSON.stringify({ operation: 'transcode' }))
    const response = await app.request('/api/media/video/edit', {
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
