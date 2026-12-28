import test from 'node:test'
import assert from 'node:assert/strict'
import { createArtifactDownloadUrl, verifyArtifactDownloadToken } from '../src/artifacts/links.js'

test('artifact download links are signed and expire', () => {
  const previous = process.env.VIVANT_ARTIFACT_SIGNING_KEY
  process.env.VIVANT_ARTIFACT_SIGNING_KEY = 'artifact-signing-secret-with-at-least-32-characters'
  try {
    const url = createArtifactDownloadUrl('workspace-id', 'artifact-id', 3600)
    assert.ok(url)
    const parsed = new URL(url, 'https://vivant.invalid')
    const expires = parsed.searchParams.get('expires') || undefined
    const token = parsed.searchParams.get('token') || undefined
    assert.equal(verifyArtifactDownloadToken('workspace-id', 'artifact-id', expires, token), true)
    assert.equal(verifyArtifactDownloadToken('other-workspace', 'artifact-id', expires, token), false)
    assert.equal(verifyArtifactDownloadToken('workspace-id', 'artifact-id', String(Math.floor(Date.now()/1000)-1), token), false)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_ARTIFACT_SIGNING_KEY
    else process.env.VIVANT_ARTIFACT_SIGNING_KEY = previous
  }
})
