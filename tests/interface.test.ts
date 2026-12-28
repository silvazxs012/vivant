import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('GET /app serves the complete VIVANT workspace', async () => {
  const response = await app.request('/app')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') || '', /text\\/html/)
  const html = await response.text()
  assert.match(html, /VIVANT/)
  assert.match(html, /interface\\.css/)
  for (const view of ['chat', 'agents', 'memory', 'reviews']) {
    assert.match(html, new RegExp('id="view-' + view + '"'))
  }
  assert.match(html, /settings-dialog/)
  assert.match(html, /mobile-scrim/)
})

test('VIVANT workspace stylesheet is served with its design tokens', async () => {
  const response = await app.request('/public/assets/interface.css')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') || '', /text\\/css/)
  const css = await response.text()
  assert.match(css, /--anthracite/)
  assert.match(css, /--sand/)
  assert.match(css, /--coral/)
  assert.match(css, /prefers-reduced-motion/)
  assert.match(css, /max-width:650px/)
})

test('VIVANT workspace client script is served', async () => {
  const response = await app.request('/public/assets/interface.js')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') || '', /javascript/)
  const script = await response.text()
  assert.match(script, /sessionStorage/)
  assert.match(script, /loadProviders/)
  assert.match(script, /resolveReview/)
  assert.match(script, /loadMemories/)
})

test('workspace reads the real agent catalog and provider status endpoints', async () => {
  const [agents, models, health] = await Promise.all([
    app.request('/api/agents'),
    app.request('/api/models'),
    app.request('/api/health')
  ])
  assert.equal(agents.status, 200)
  assert.equal(models.status, 200)
  assert.equal(health.status, 200)
  const agentData = await agents.json()
  assert.equal(agentData.agents.length, 6)
  const modelData = await models.json()
  assert.equal(typeof modelData.configured, 'boolean')
  assert.ok(Array.isArray(modelData.providers))
})
