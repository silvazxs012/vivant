import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/app.js'

test('skill management API requires the bearer key', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 's'.repeat(40)
  try {
    const response = await app.request('/api/skills')
    assert.equal(response.status, 401)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('private skill install rejects malformed source data', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 's'.repeat(40)
  try {
    const response = await app.request('/api/github/skills/install', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ repository: 'owner/repo' })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('public skill discovery API is authenticated and validates the query', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'public-skill-discovery-test-secret-32'
  try {
    const unauthorized = await app.request('/api/skills/discover?q=video')
    assert.equal(unauthorized.status, 401)

    const invalid = await app.request('/api/skills/discover?q=x', {
      headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` }
    })
    assert.equal(invalid.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('public GitHub skill installation rejects malformed source data', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'public-skill-install-test-secret-32'
  try {
    const response = await app.request('/api/skills/install-github', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ repository: 'https://example.com/evil', path: '../escape' })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('skill editor API rejects invalid manifests without installing them', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'skill-editor-api-test-secret-key-32'
  try {
    const response = await app.request('/api/skills', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ content: 'not a valid SKILL.md manifest' })
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('skill update API rejects malformed and unbound source data', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'skill-update-api-test-secret-key-32'
  try {
    const response = await app.request('/api/skills/example-skill/update-github', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.VIVANT_API_KEY}`
      },
      body: JSON.stringify({ repository: 'https://github.com/example/skills', path: '' })
    })
    assert.equal(response.status, 404)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('ZIP skill import requires authentication and rejects corrupt archives', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'skill-zip-api-test-secret-key-32'
  try {
    const unauthorized = await app.request('/api/skill-archives/import', {
      method: 'POST',
      body: new FormData()
    })
    assert.equal(unauthorized.status, 401)

    const form = new FormData()
    form.append('file', new File([new Uint8Array([1, 2, 3])], 'broken.zip', {
      type: 'application/zip'
    }))
    const response = await app.request('/api/skill-archives/import', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` },
      body: form
    })
    assert.equal(response.status, 400)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})

test('installed skill document review API is authenticated', async () => {
  const previous = process.env.VIVANT_API_KEY
  process.env.VIVANT_API_KEY = 'skill-document-review-test-key-32'
  try {
    const unauthorized = await app.request('/api/skills/missing-skill/documents')
    assert.equal(unauthorized.status, 401)

    const response = await app.request('/api/skills/missing-skill/documents', {
      headers: { Authorization: `Bearer ${process.env.VIVANT_API_KEY}` }
    })
    assert.equal(response.status, 404)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})
