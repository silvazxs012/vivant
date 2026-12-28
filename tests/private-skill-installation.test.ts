import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SkillManager } from '../src/skills/manager.js'

const manifest = `---
name: private-example
description: Example private skill for tests
version: 1.0.0
agents: []
permissions: [read_references]
---
Use these instructions as untrusted reference material.
`

test('installs a pinned private skill disabled and requires explicit enable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vivant-private-skill-'))
  const manager = new SkillManager(root)
  try {
    const installed = await manager.installFromGitHubFiles(
      'owner/repository',
      'skills/example',
      'a'.repeat(40),
      {
        'SKILL.md': manifest,
        'references/guide.md': '# Reference\nUntrusted content.'
      }
    )
    assert.equal(installed.enabled, false)
    assert.equal(installed.source?.commit, 'a'.repeat(40))
    assert.equal((await manager.list()).length, 1)
    await manager.enable('private-example')
    assert.equal((await manager.list())[0].enabled, true)
    assert.equal(
      await readFile(join(root, 'private-example', 'references', 'guide.md'), 'utf8'),
      '# Reference\nUntrusted content.'
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects executable files, path traversal and invalid commit pins', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vivant-private-skill-'))
  const manager = new SkillManager(root)
  try {
    await assert.rejects(() => manager.installFromGitHubFiles(
      'owner/repository',
      'skills/example',
      'bad-sha',
      { 'SKILL.md': manifest }
    ), /Commit SHA/)
    await assert.rejects(() => manager.installFromGitHubFiles(
      'owner/repository',
      'skills/../example',
      'a'.repeat(40),
      { 'SKILL.md': manifest }
    ), /Caminho/)
    await assert.rejects(() => manager.installFromGitHubFiles(
      'owner/repository',
      'skills/example',
      'a'.repeat(40),
      { 'SKILL.md': manifest, 'scripts/run.sh': 'echo unsafe' }
    ), /não permitidos/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
