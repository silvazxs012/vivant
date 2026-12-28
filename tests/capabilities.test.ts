import test from 'node:test'
import assert from 'node:assert/strict'
import { getCapabilityCatalog } from '../src/capabilities/catalog.js'

test('catalog reports implemented, configured and planned capabilities separately', () => {
  const catalog = getCapabilityCatalog({}, false)
  const byId = new Map(catalog.map(item => [item.id, item]))
  assert.equal(byId.get('skills.manage')?.status, 'available')
  assert.equal(byId.get('skills.discover')?.status, 'available')
  assert.equal(byId.get('intelligence.chat')?.status, 'needs_configuration')
  assert.equal(byId.get('image.generate')?.status, 'needs_configuration')
  assert.equal(byId.get('video.generate')?.status, 'planned')
  assert.equal(byId.get('documents.create')?.status, 'planned')
  assert.equal(byId.get('audio.process')?.status, 'planned')
})

test('catalog enables only capabilities whose provider credentials are configured', () => {
  const catalog = getCapabilityCatalog({
    OPENAI_API_KEY: 'configured',
    GEMINI_API_KEY: 'configured'
  }, true)
  const byId = new Map(catalog.map(item => [item.id, item]))
  assert.equal(byId.get('intelligence.chat')?.status, 'available')
  assert.equal(byId.get('development.assist')?.status, 'available')
  assert.equal(byId.get('image.generate')?.status, 'available')
  assert.equal(byId.get('image.analyze')?.status, 'available')
  assert.equal(byId.get('video.analyze')?.status, 'available')
  assert.equal(byId.get('video.edit')?.status, 'planned')
})
