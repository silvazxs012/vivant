import test from 'node:test'
import assert from 'node:assert/strict'
import { executeAgent } from '../src/agents/execute.js'
import { ToolRegistry } from '../src/tools/registry.js'
import type { AIProvider, GenerateOptions, GenerateResult } from '../src/providers/types.js'

function mockProvider(responses: string[]) {
  let calls = 0
  const provider: AIProvider = {
    name: 'mock',
    model: 'mock-model',
    async generate(_options: GenerateOptions): Promise<GenerateResult> {
      const text = responses[calls++] ?? 'resposta extra'
      return { text, provider: 'mock', model: 'mock-model' }
    }
  }
  return { provider, getCalls: () => calls }
}

test('agente solicita ferramenta e recebe resposta final do modelo', async () => {
  const mock = mockProvider([
    JSON.stringify({
      tool_call: {
        name: 'text.analyze',
        input: { text: 'um dois três' }
      }
    }),
    'O texto possui três palavras.'
  ])

  const result = await executeAgent(
    { provider: mock.provider, message: 'Analise este texto.', tools: new ToolRegistry() },
    'reasoning',
    'Raciocínio',
    'Você é um agente de raciocínio.'
  )

  assert.equal(result.result.text, 'O texto possui três palavras.')
  assert.equal(mock.getCalls(), 2)
})

test('agente não executa chamadas repetidas na resposta final', async () => {
  const mock = mockProvider([
    JSON.stringify({
      tool_call: {
        name: 'time.current',
        input: {}
      }
    }),
    JSON.stringify({
      tool_call: {
        name: 'text.analyze',
        input: { text: 'não executar' }
      }
    })
  ])

  const result = await executeAgent(
    { provider: mock.provider, message: 'Que horas são?', tools: new ToolRegistry() },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.ok(result.result.text.includes('tool_call'))
  assert.equal(mock.getCalls(), 2)
})

test('agente sem registry não executa JSON de ferramenta', async () => {
  const request = JSON.stringify({
    tool_call: { name: 'time.current', input: {} }
  })
  const mock = mockProvider([request])

  const result = await executeAgent(
    { provider: mock.provider, message: 'Teste' },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(result.result.text, request)
  assert.equal(mock.getCalls(), 1)
})
