import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateMediaFile, validateMediaPrompt } from '../src/media/service.js'

test('accepts bounded prompts and rejects empty or oversized prompts', () => {
  assert.equal(validateMediaPrompt('Descreva esta imagem.'), true)
  assert.equal(validateMediaPrompt('   '), false)
  assert.equal(validateMediaPrompt('x'.repeat(4001)), false)
})

test('validates image MIME types and size limits', () => {
  assert.equal(validateMediaFile({ type: 'image/png', size: 1024 }, 'image'), true)
  assert.equal(validateMediaFile({ type: 'image/svg+xml', size: 1024 }, 'image'), false)
  assert.equal(validateMediaFile({ type: 'image/jpeg', size: 10 * 1024 * 1024 + 1 }, 'image'), false)
})

test('validates video MIME types and size limits', () => {
  assert.equal(validateMediaFile({ type: 'video/mp4', size: 1024 }, 'video'), true)
  assert.equal(validateMediaFile({ type: 'video/x-msvideo', size: 1024 }, 'video'), false)
  assert.equal(validateMediaFile({ type: 'video/mp4', size: 18 * 1024 * 1024 + 1 }, 'video'), false)
})
