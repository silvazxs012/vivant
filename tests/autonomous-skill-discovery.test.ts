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


import { shouldEvaluateSkillNeed, parseContextualSkillDecision, parseSemanticSkillRanking } from '../src/skills/autonomous.js'

test('contextual discovery skips greetings and simple arithmetic', () => {
  assert.equal(shouldEvaluateSkillNeed('Quanto é 2 × 2?'), false)
  assert.equal(shouldEvaluateSkillNeed('2x2'), false)
  assert.equal(shouldEvaluateSkillNeed('Olá, tudo bem?'), false)
  assert.equal(shouldEvaluateSkillNeed('Obrigado!'), false)
})

test('contextual discovery evaluates specialized tasks without asking the user to install a Skill', () => {
  assert.equal(shouldEvaluateSkillNeed('Crie um produto low ticket para vender online.'), true)
  assert.equal(shouldEvaluateSkillNeed('Create a low-ticket digital product for sale.'), true)
  assert.equal(shouldEvaluateSkillNeed('Edite este vídeo com estética cinematográfica.'), true)
  assert.equal(shouldEvaluateSkillNeed('Desenvolva uma identidade visual para minha marca.'), true)
  assert.equal(shouldEvaluateSkillNeed('Analise o arquivo que anexei.' , true), true)
})

test('contextual Skill decision requires valid JSON, confidence and meaningful benefit', () => {
  assert.equal(parseContextualSkillDecision('not json'), null)
  assert.equal(parseContextualSkillDecision('{"needSkill":true,"searchQuery":"digital product","reason":"useful","expectedBenefit":0.2,"confidence":0.99}')?.needSkill, false)
  assert.equal(parseContextualSkillDecision('{"needSkill":true,"searchQuery":"digital product","reason":"useful","expectedBenefit":0.9,"confidence":0.5}')?.needSkill, false)
  const decision = parseContextualSkillDecision('{"needSkill":true,"searchQuery":"digital product offer design copywriting","reason":"specialized process","expectedBenefit":0.88,"confidence":0.91}')
  assert.equal(decision?.needSkill, true)
  assert.equal(decision?.searchQuery, 'digital product offer design copywriting')
})

test('contextual Skill decision rejects malformed or unsafe search queries', () => {
  assert.equal(parseContextualSkillDecision('{"needSkill":true,"searchQuery":"x","reason":"x","expectedBenefit":0.9,"confidence":0.9}')?.needSkill, false)
  assert.equal(parseContextualSkillDecision('{"needSkill":true,"searchQuery":"bad\\nquery","reason":"x","expectedBenefit":0.9,"confidence":0.9}')?.needSkill, false)
})


test('accepts a modest but worthwhile benefit when confidence is high', () => {
  const decision = parseContextualSkillDecision('{"needSkill":true,"searchQuery":"offer design digital product","reason":"adds a useful specialized workflow","expectedBenefit":0.4,"confidence":0.9}')
  assert.equal(decision?.needSkill, true)
})


test('semantic Skill ranking accepts only confident in-range candidate selections', () => {
  const valid = parseSemanticSkillRanking('{"candidateIndex":1,"confidence":0.88,"reason":"directly matches the task workflow"}', 2)
  assert.equal(valid?.candidateIndex, 1)
  assert.equal(parseSemanticSkillRanking('{"candidateIndex":2,"confidence":0.99,"reason":"outside list"}', 2), null)
  assert.equal(parseSemanticSkillRanking('{"candidateIndex":0,"confidence":0.6,"reason":"uncertain"}', 2), null)
  assert.equal(parseSemanticSkillRanking('{"candidateIndex":-1,"confidence":0.99,"reason":"none"}', 2), null)
  assert.equal(parseSemanticSkillRanking('not json', 2), null)
})
