import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { discoverSelectedGitHubSkills } from '../src/github/app.js'

test('private Skill discovery searches all granted repositories when no selection exists', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vivant-github-skills-'))
  const previous = {
    appId: process.env.GITHUB_APP_ID,
    installationId: process.env.GITHUB_APP_INSTALLATION_ID,
    privateKey: process.env.GITHUB_APP_PRIVATE_KEY,
    selectionFile: process.env.VIVANT_GITHUB_SELECTION_FILE,
    fetch: globalThis.fetch
  }
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  })
  const commit = 'a'.repeat(40)
  const tokenBodies: Array<Record<string, unknown>> = []
  process.env.GITHUB_APP_ID = '12345'
  process.env.GITHUB_APP_INSTALLATION_ID = '67890'
  process.env.GITHUB_APP_PRIVATE_KEY = privateKey
  process.env.VIVANT_GITHUB_SELECTION_FILE = join(directory, 'selection.json')

  globalThis.fetch = (async (input, init) => {
    const url = String(input)
    if (url.endsWith('/app/installations/67890/access_tokens')) {
      tokenBodies.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>)
      return new Response(JSON.stringify({ token: 'installation-token' }), { status: 201 })
    }
    if (url.includes('/installation/repositories?')) {
      return new Response(JSON.stringify({
        repositories: [{
          id: 101,
          full_name: 'owner/private-repo',
          private: true,
          default_branch: 'main',
          html_url: 'https://github.com/owner/private-repo'
        }]
      }), { status: 200 })
    }
    if (url.endsWith('/commits/main')) {
      return new Response(JSON.stringify({ sha: commit }), { status: 200 })
    }
    if (url.includes('/git/trees/')) {
      return new Response(JSON.stringify({
        truncated: false,
        tree: [{ path: 'skills/research/SKILL.md', type: 'blob', mode: '100644', sha: 'b'.repeat(40) }]
      }), { status: 200 })
    }
    if (url.includes('/contents/skills/research/SKILL.md?ref=')) {
      return new Response(JSON.stringify({
        encoding: 'base64',
        content: Buffer.from('---\\nname: private-research\\ndescription: Research helper\\n---\\nInstructions.').toString('base64')
      }), { status: 200 })
    }
    return new Response(JSON.stringify({ message: 'unexpected URL: ' + url }), { status: 404 })
  }) as typeof fetch

  try {
    const skills = await discoverSelectedGitHubSkills()
    assert.equal(skills.length, 1)
    assert.equal(skills[0].repository, 'owner/private-repo')
    assert.equal(skills[0].path, 'skills/research/SKILL.md')
    assert.equal(skills[0].commit, commit)
    assert.equal(tokenBodies.length, 2)
    assert.ok(tokenBodies.every(body => !('repository_ids' in body)))
    assert.deepEqual(tokenBodies[0].permissions, { contents: 'read', metadata: 'read' })
  } finally {
    globalThis.fetch = previous.fetch
    if (previous.appId === undefined) delete process.env.GITHUB_APP_ID
    else process.env.GITHUB_APP_ID = previous.appId
    if (previous.installationId === undefined) delete process.env.GITHUB_APP_INSTALLATION_ID
    else process.env.GITHUB_APP_INSTALLATION_ID = previous.installationId
    if (previous.privateKey === undefined) delete process.env.GITHUB_APP_PRIVATE_KEY
    else process.env.GITHUB_APP_PRIVATE_KEY = previous.privateKey
    if (previous.selectionFile === undefined) delete process.env.VIVANT_GITHUB_SELECTION_FILE
    else process.env.VIVANT_GITHUB_SELECTION_FILE = previous.selectionFile
    await rm(directory, { recursive: true, force: true })
  }
})
