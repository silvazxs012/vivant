import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('GET /app serves the complete VIVANT workspace', async () => {
  const response = await app.request('/app')
  assert.equal(response.status, 200)
  assert.ok((response.headers.get('content-type') || '').includes('text/html'))
  const html = await response.text()
  assert.ok(html.includes('VIVANT'))
  assert.ok(html.includes('interface.css'))
  for (const view of ['chat', 'agents', 'memory', 'reviews']) {
    assert.ok(html.includes('id="view-' + view + '"'))
  }
  assert.ok(html.includes('settings-dialog'))
  assert.ok(html.includes('mobile-scrim'))
  assert.ok(html.includes('vivant-orca.webp'))
  assert.ok(html.includes('id="view-capabilities"'))
  assert.ok(html.includes('id="public-skill-search-form"'))
  assert.ok(html.includes('id="skill-create-form"'))
  assert.ok(html.includes('id="skill-zip-form"'))
  assert.ok(html.includes('id="media-image-edit-form"'))
})

test('VIVANT workspace stylesheet is served with its design tokens', async () => {
  const response = await app.request('/public/assets/interface.css')
  assert.equal(response.status, 200)
  assert.ok((response.headers.get('content-type') || '').includes('text/css'))
  const css = await response.text()
  assert.ok(css.includes('--anthracite'))
  assert.ok(css.includes('--sand'))
  assert.ok(css.includes('--coral'))
  assert.ok(css.includes('prefers-reduced-motion'))
  assert.ok(css.includes('max-width:650px'))
  assert.ok(css.includes('object-fit:contain'))
  assert.ok(css.includes('border-radius:0!important'))
  assert.ok(css.includes('background:transparent!important'))
  assert.ok(css.includes('SF Pro Display'))
  assert.ok(css.includes('--anthracite:#08090b'))
  assert.ok(css.includes('.markdown-content table'))
  assert.ok(css.includes('.shell{grid-template-columns:224px'))
})

test('VIVANT workspace client script is served', async () => {
  const response = await app.request('/public/assets/interface.js')
  assert.equal(response.status, 200)
  assert.ok((response.headers.get('content-type') || '').includes('javascript'))
  const script = await response.text()
  assert.ok(script.includes('sessionStorage'))
  assert.ok(script.includes('loadProviders'))
  assert.ok(script.includes('resolveReview'))
  assert.ok(script.includes('loadMemories'))
  assert.ok(script.includes('function renderMarkdown'))
  assert.ok(script.includes("body.classList.add('markdown-content')"))
  assert.ok(script.includes("createElement('table')"))
  assert.ok(script.includes('addOutcomeFeedback(assistantMessage,result.outcomeId)'))
  assert.ok(!script.includes('addOutcomeFeedback(assistantMessage,result.workspaceId)'))
  assert.ok(script.includes("api('/api/capabilities')"))
  assert.ok(script.includes('loadCapabilities'))
  assert.ok(script.includes('/api/skills/discover?q='))
  assert.ok(script.includes('/api/skills/install-github'))
  assert.ok(script.includes("'/documents'"))
  assert.ok(script.includes('Revisar SKILL.md e referências vinculadas'))
  assert.ok(script.includes('Risco alto'))
  assert.ok(script.includes('security.findings'))
  assert.ok(script.includes('/update-github'))
  assert.ok(script.includes("$('#skill-create-form').addEventListener('submit'"))
  assert.ok(script.includes("api('/api/skill-archives/import'"))
  assert.ok(script.includes("api('/api/media/images/edit'"))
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

test('approved VIVANT orca logo asset is served as WebP', async () => {
  const response = await app.request('/public/assets/vivant-orca.webp')
  assert.equal(response.status, 200)
  assert.ok((response.headers.get('content-type') || '').includes('image/webp'))
  const bytes = await response.arrayBuffer()
  assert.ok(bytes.byteLength > 1000)
})
