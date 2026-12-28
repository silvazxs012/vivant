import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isAllowedSkillDocument } from '../src/skills/manager.js'

test('allows only the skill manifest and markdown references', () => {
  assert.equal(isAllowedSkillDocument('SKILL.md'), true)
  assert.equal(isAllowedSkillDocument('references/guide.md'), true)
  assert.equal(isAllowedSkillDocument('references/nested/guide.md'), true)
})

test('rejects executable, binary, and unrelated files', () => {
  for (const path of [
    'index.js',
    'run.py',
    'scripts/install.sh',
    'references/tool.ts',
    'assets/image.png',
    'README.md',
    '../SKILL.md',
    'references/../../outside.md'
  ]) {
    assert.equal(isAllowedSkillDocument(path), false, path)
  }
})

test('normalizes Windows separators before checking skill documents', () => {
  assert.equal(isAllowedSkillDocument('references\\guide.md'), true)
  assert.equal(isAllowedSkillDocument('references\\..\\secret.md'), false)
})
