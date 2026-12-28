import test from 'node:test'
import assert from 'node:assert/strict'
import { validateVideoEdit, validateVideoUpload, generateVideo } from '../src/media/video.js'

test('video upload accepts only supported MIME types and bounded non-empty files', () => {
  assert.equal(validateVideoUpload({ type: 'video/mp4', size: 1024 }), true)
  assert.equal(validateVideoUpload({ type: 'video/x-msvideo', size: 1024 }), false)
  assert.equal(validateVideoUpload({ type: 'video/mp4', size: 0 }), false)
  assert.equal(validateVideoUpload({ type: 'video/mp4', size: 19 * 1024 * 1024 }), false)
})

test('video edit validates exact operations and bounded trim parameters', () => {
  assert.equal(validateVideoEdit({ operation: 'transcode' }), true)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: 2, durationSeconds: 8 }), true)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: -1, durationSeconds: 8 }), false)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: 0, durationSeconds: 601 }), false)
  assert.equal(validateVideoEdit({ operation: 'trim', startSeconds: 2 }), false)
  assert.equal(validateVideoEdit({ operation: 'transcode', extra: true }), false)
})

test('video generation fails closed when provider configuration is missing', async () => {
  const previousToken = process.env.REPLICATE_API_TOKEN
  const previousModel = process.env.REPLICATE_VIDEO_MODEL
  delete process.env.REPLICATE_API_TOKEN
  delete process.env.REPLICATE_VIDEO_MODEL
  try {
    await assert.rejects(
      generateVideo('A cinematic landscape', async () => {
        throw new Error('Network must not be called without credentials')
      }),
      /Configure REPLICATE_API_TOKEN/
    )
  } finally {
    if (previousToken !== undefined) process.env.REPLICATE_API_TOKEN = previousToken
    if (previousModel !== undefined) process.env.REPLICATE_VIDEO_MODEL = previousModel
  }
})
