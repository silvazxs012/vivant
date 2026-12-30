import test from 'node:test'
import assert from 'node:assert/strict'
import { getCapabilityCatalog } from '../src/capabilities/catalog.js'
import { app } from '../src/app.js'
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('catalog reports implemented, configured and planned capabilities separately', () => {
  const catalog = getCapabilityCatalog({}, false)
  const byId = new Map(catalog.map(item => [item.id, item]))
  assert.equal(byId.get('skills.manage')?.status, 'available')
  assert.equal(byId.get('skills.discover')?.status, 'available')
  assert.equal(byId.get('research.deep')?.status, 'needs_configuration')
  assert.equal(byId.get('intelligence.chat')?.status, 'needs_configuration')
  assert.equal(byId.get('image.generate')?.status, 'needs_configuration')
  assert.equal(byId.get('image.edit')?.status, 'needs_configuration')
  assert.equal(byId.get('video.generate')?.status, 'needs_configuration')
  assert.equal(byId.get('documents.create')?.status, 'available')
  assert.equal(byId.get('audio.analyze')?.status, 'needs_configuration')
  assert.equal(byId.get('audio.generate')?.status, 'needs_configuration')
  assert.equal(byId.get('audio.edit')?.status, 'needs_configuration')
})

test('catalog enables only capabilities whose provider credentials are configured', () => {
  const catalog = getCapabilityCatalog({
    OPENAI_API_KEY: 'configured',
    GEMINI_API_KEY: 'configured',
    TAVILY_API_KEY: 'configured'
  }, true)
  const byId = new Map(catalog.map(item => [item.id, item]))
  assert.equal(byId.get('intelligence.chat')?.status, 'available')
  assert.equal(byId.get('development.assist')?.status, 'available')
  assert.equal(byId.get('research.deep')?.status, 'available')
  assert.equal(byId.get('image.generate')?.status, 'available')
  assert.equal(byId.get('image.edit')?.status, 'available')
  assert.equal(byId.get('image.analyze')?.status, 'available')
  assert.equal(byId.get('video.analyze')?.status, 'available')
  assert.equal(byId.get('audio.analyze')?.status, 'available')
  assert.equal(byId.get('video.edit')?.status, 'needs_configuration')
})

test('capability catalog API exposes current readiness without credentials', async () => {
  const response = await app.request('/api/capabilities')
  assert.equal(response.status, 200)
  const data = await response.json() as { capabilities: Array<{ id: string; status: string }> }
  assert.ok(data.capabilities.some(item => item.id === 'video.generate' && item.status === 'needs_configuration'))
  assert.ok(data.capabilities.some(item => item.id === 'skills.discover' && item.status === 'available'))
})

test('video capabilities become available only with explicit provider and FFmpeg configuration', () => {
  const catalog = getCapabilityCatalog({
    REPLICATE_API_TOKEN: 'configured',
    REPLICATE_VIDEO_MODEL: 'provider/video-model',
    FFMPEG_PATH: '/usr/bin/ffmpeg'
  }, true)
  const byId = new Map(catalog.map(item => [item.id, item]))
  assert.equal(byId.get('video.generate')?.status, 'available')
  assert.equal(byId.get('video.edit')?.status, 'available')
})

test('voice generation capability requires the OpenAI key', () => {
  const catalog = getCapabilityCatalog({ OPENAI_API_KEY: 'configured' }, true)
  const voice = catalog.find(item => item.id === 'audio.generate')
  assert.equal(voice?.status, 'available')
  assert.equal(voice?.execution, 'external_provider')
})

test('audio editing capability becomes available only with FFmpeg configured', () => {
  const catalog = getCapabilityCatalog({ FFMPEG_PATH: '/usr/bin/ffmpeg' }, true)
  assert.equal(catalog.find(item => item.id === 'audio.edit')?.status, 'available')
})


test('FFmpeg is detected from PATH when FFMPEG_PATH is not explicitly set', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vivant-ffmpeg-path-'))
  const executable = join(directory, 'ffmpeg')
  try {
    await writeFile(executable, ['#!/bin/sh', 'exit 0', ''].join(String.fromCharCode(10)), { mode: 0o700 })
    await chmod(executable, 0o700)
    const catalog = getCapabilityCatalog({ PATH: directory }, true)
    const byId = new Map(catalog.map(item => [item.id, item]))
    assert.equal(byId.get('video.edit')?.status, 'available')
    assert.equal(byId.get('audio.edit')?.status, 'available')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('FFmpeg is not reported available when it is absent from PATH', () => {
  const catalog = getCapabilityCatalog({ PATH: '' }, true)
  const byId = new Map(catalog.map(item => [item.id, item]))
  assert.equal(byId.get('video.edit')?.status, 'needs_configuration')
  assert.equal(byId.get('audio.edit')?.status, 'needs_configuration')
})
