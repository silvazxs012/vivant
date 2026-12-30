import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('API expõe perfis adaptativos sem credenciais ou segredos', async () => {
  const response = await app.request('/api/intelligence/config')
  assert.equal(response.status, 200)
  const data = await response.json() as {
    profiles: Array<{
      agentId: string
      simple: { temperature: number; maxTokens: number }
      complex: { temperature: number; maxTokens: number }
    }>
  }

  assert.ok(data.profiles.some(profile => profile.agentId === 'programming'))
  const programming = data.profiles.find(profile => profile.agentId === 'programming')
  assert.ok(programming)
  assert.equal(programming.simple.temperature, 0.05)
  assert.ok(programming.complex.maxTokens > programming.simple.maxTokens)
  assert.equal(JSON.stringify(data).includes('API_KEY'), false)
})

test('API de modelos expõe saúde dos provedores sem expor credenciais', async () => {
  const response = await app.request('/api/models')
  assert.equal(response.status, 200)
  const data = await response.json() as { providerHealth: unknown[] }
  assert.ok(Array.isArray(data.providerHealth))
  assert.equal(JSON.stringify(data).includes('API_KEY'), false)
})
