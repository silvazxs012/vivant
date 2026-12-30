import test from 'node:test'
import assert from 'node:assert/strict'
import type { AIProvider } from '../src/providers/types.js'
import { orderProvidersForAgent } from '../src/orchestrator/index.js'

const names = [
  'muse-puter', 'mistral', 'qwen', 'deepseek',
  'openrouter', 'muse', 'groq', 'gemini', 'chatgpt'
]

const providers = names.map(name => ({
  name,
  model: `${name}-test`,
  generate: async () => {
    throw new Error('Teste de roteamento: geração não permitida.')
  }
})) as unknown as AIProvider[]

for (const agentId of [
  'programming', 'research', 'communication',
  'reasoning', 'audit', 'synthesis'
]) {
  test(`${agentId}: permite Groq, OpenRouter, Gemini e ChatGPT SIWC`, () => {
    const ordered = orderProvidersForAgent(providers, agentId)
    assert.deepEqual(
      ordered.map(provider => provider.name).sort(),
      ['chatgpt', 'gemini', 'groq', 'muse-puter', 'openrouter']
    )
  })
}

test('bloqueia todos os provedores não autorizados', () => {
  const unauthorized = providers.filter(provider =>
    !['groq', 'openrouter', 'gemini', 'chatgpt', 'muse-puter'].includes(provider.name)
  )
  assert.deepEqual(
    orderProvidersForAgent(unauthorized, 'programming'),
    []
  )
})
