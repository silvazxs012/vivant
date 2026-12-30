import test from 'node:test'
import assert from 'node:assert/strict'
import { executeAgent } from '../src/agents/execute.js'
import type { AIProvider, GenerateOptions } from '../src/providers/types.js'

function captureProvider() {
  let received: GenerateOptions | null = null
  const provider: AIProvider = {
    name: 'mock',
    model: 'mock-model',
    async generate(options) {
      received = options
      return { text: 'Resposta de teste', provider: 'mock', model: 'mock-model' }
    }
  }
  return { provider, get received() { return received } }
}

test('executeAgent aplica perfil de programação e complexidade', async () => {
  const mock = captureProvider()
  await executeAgent(
    { provider: mock.provider, message: 'Implemente uma solução complexa.', complexity: 'complex' },
    'programming',
    'Programação',
    'Você é um agente de programação.'
  )

  assert.ok(mock.received)
  assert.equal(mock.received.temperature, 0.1)
  assert.equal(mock.received.topP, 1)
  assert.equal(mock.received.maxTokens, 5625)
  assert.equal(mock.received.reasoningEffort, 'high')
  assert.equal(mock.received.timeoutMs, 60000)
})

test('executeAgent reduz orçamento e esforço em tarefas simples', async () => {
  const mock = captureProvider()
  await executeAgent(
    { provider: mock.provider, message: 'Explique um conceito simples.', complexity: 'simple' },
    'reasoning',
    'Raciocínio',
    'Você é um agente de raciocínio.'
  )

  assert.ok(mock.received)
  assert.equal(mock.received.maxTokens, 2250)
  assert.equal(mock.received.reasoningEffort, 'low')
})
