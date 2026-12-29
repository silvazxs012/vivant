import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('workspace artifact upload and signed download are connected end to end', async () => {
  const previousKey = process.env.VIVANT_API_KEY
  const previousSigning = process.env.VIVANT_ARTIFACT_SIGNING_KEY
  process.env.VIVANT_API_KEY = 'artifact-api-test-secret-with-more-than-32-characters'
  process.env.VIVANT_ARTIFACT_SIGNING_KEY = 'artifact-download-test-secret-with-more-than-32-characters'
  try {
    const headers = {
      Authorization: `Bearer ${process.env.VIVANT_API_KEY}`,
      'Content-Type': 'application/json'
    }
    const created = await app.request('/api/workspaces', {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: 'Teste de anexo' })
    })
    assert.equal(created.status, 201)
    const { workspaceId } = await created.json() as { workspaceId: string }
    const form = new FormData()
    form.append('file', new File(['arquivo para análise'], 'anexo.txt', { type: 'text/plain' }))
    const upload = await app.request(`/api/workspaces/${workspaceId}/artifacts/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` },
      body: form
    })
    assert.equal(upload.status, 201)
    const { artifact } = await upload.json() as { artifact: { id: string; downloadUrl: string } }
    assert.ok(artifact.id)
    assert.ok(artifact.downloadUrl)
    const download = await app.request(artifact.downloadUrl)
    assert.equal(download.status, 200)
    assert.equal(await download.text(), 'arquivo para análise')
    const history = await app.request(`/api/workspaces/${workspaceId}`, {
      headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` }
    })
    assert.equal(history.status, 200)
    const saved = await history.json() as { artifacts: Array<{ id: string; filename: string }> }
    assert.equal(saved.artifacts.length, 1)
    assert.equal(saved.artifacts[0].id, artifact.id)
    const removed = await app.request(
      `/api/workspaces/${workspaceId}/artifacts/${artifact.id}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` } }
    )
    assert.equal(removed.status, 200)
    const refreshed = await app.request(`/api/workspaces/${workspaceId}`, {
      headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` }
    })
    const afterRemoval = await refreshed.json() as { artifacts: unknown[] }
    assert.equal(afterRemoval.artifacts.length, 0)
  } finally {
    if (previousKey === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previousKey
    if (previousSigning === undefined) delete process.env.VIVANT_ARTIFACT_SIGNING_KEY
    else process.env.VIVANT_ARTIFACT_SIGNING_KEY = previousSigning
  }
})

test('workspace artifact download rejects forged signatures', async () => {
  const response = await app.request('/api/artifacts/any/thing?expires=1999999999&token='+'0'.repeat(64))
  assert.equal(response.status, 403)
})
