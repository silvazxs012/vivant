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

  const received = mock.received
  assert.ok(received)
  assert.equal(received.temperature, 0.15)
  assert.equal(received.topP, 0.95)
  assert.equal(received.maxTokens, 5625)
  assert.equal(received.reasoningEffort, 'high')
  assert.equal(received.timeoutMs, 60000)
})

test('executeAgent reduz orçamento e esforço em tarefas simples', async () => {
  const mock = captureProvider()
  await executeAgent(
    { provider: mock.provider, message: 'Explique um conceito simples.', complexity: 'simple' },
    'reasoning',
    'Raciocínio',
    'Você é um agente de raciocínio.'
  )

  const received = mock.received
  assert.ok(received)
  assert.equal(received.maxTokens, 2250)
  assert.equal(received.reasoningEffort, 'low')
})


test('executeAgent propaga seed e stop configurados ao provedor', async () => {
  const previousSeed = process.env.VIVANT_GENERATION_SEED
  const previousStop = process.env.VIVANT_STOP_SEQUENCES
  process.env.VIVANT_GENERATION_SEED = '123'
  process.env.VIVANT_STOP_SEQUENCES = 'FIM,END'
  try {
    const mock = captureProvider()
    await executeAgent(
      { provider: mock.provider, message: 'Faça uma análise.', complexity: 'complex' },
      'audit',
      'Auditoria',
      'Você é um agente de auditoria.'
    )
    assert.ok(mock.received)
    assert.equal(mock.received.seed, 123)
    assert.deepEqual(mock.received.stop, ['FIM', 'END'])
    assert.equal(mock.received.temperature, 0.15)
    assert.equal(mock.received.topP, 0.95)
  } finally {
    if (previousSeed === undefined) delete process.env.VIVANT_GENERATION_SEED
    else process.env.VIVANT_GENERATION_SEED = previousSeed
    if (previousStop === undefined) delete process.env.VIVANT_STOP_SEQUENCES
    else process.env.VIVANT_STOP_SEQUENCES = previousStop
  }
})
