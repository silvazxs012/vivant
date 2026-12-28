import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('GET /app serves the VIVANT workspace', async () => {
  const response = await app.request('/app')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') || '', /text\/html/)
  const html = await response.text()
  assert.match(html, /VIVANT/)
  assert.match(html, /interface\.css/)
})

test('VIVANT workspace assets are served', async () => {
  const response = await app.request('/public/assets/interface.css')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') || '', /text\/css/)
  assert.match(await response.text(), /--anthracite/)
})
