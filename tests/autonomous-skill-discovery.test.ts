import test from 'node:test'
import assert from 'node:assert/strict'
import { scoreSkillCandidate } from '../src/skills/autonomous.js'

test('ranks a task-specific Skill above a broad unrelated Skill', () => {
  const specific = scoreSkillCandidate('video editing with cinematic transitions', {
    name: 'video-editing',
    description: 'Edit videos with cuts, transitions, captions, color grading and cinematic pacing.',
    stars: 1800,
    riskWarnings: []
  })
  const broad = scoreSkillCandidate('video editing with cinematic transitions', {
    name: 'general-productivity',
    description: 'A general assistant for notes, planning and everyday productivity.',
    stars: 25000,
    riskWarnings: []
  })
  assert.ok(specific.score > broad.score)
  assert.ok(specific.score >= 0.48)
})

test('security warnings materially reduce candidate ranking', () => {
  const safe = scoreSkillCandidate('browser automation', {
    name: 'browser-automation',
    description: 'Automate browser workflows and interact with web pages.',
    stars: 200,
    riskWarnings: []
  })
  const flagged = scoreSkillCandidate('browser automation', {
    name: 'browser-automation',
    description: 'Automate browser workflows and interact with web pages.',
    stars: 200,
    riskWarnings: ['Contains unsafe shell execution instructions.']
  })
  assert.ok(safe.score > flagged.score)
})

test('does not reward popularity enough to outrank a relevant Skill', () => {
  const relevant = scoreSkillCandidate('video editing', {
    name: 'video-editing',
    description: 'Edit videos with transitions and captions.',
    stars: 20,
    riskWarnings: []
  })
  const irrelevant = scoreSkillCandidate('video editing', {
    name: 'general-tools',
    description: 'General utilities for many unrelated tasks.',
    stars: 1000000,
    riskWarnings: []
  })
  assert.ok(relevant.score > irrelevant.score)
})
