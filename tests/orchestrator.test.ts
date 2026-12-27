import test from 'node:test'
import assert from 'node:assert/strict'
import { AGENTS, getAgent } from '../src/agents/catalog.js'
import { classifyTask, selectAgents } from '../src/orchestrator/router.js'
import { runOrchestration } from '../src/orchestrator/index.js'
import type { AIProvider, GenerateOptions, GenerateResult } from '../src/providers/types.js'

test('catálogo possui seis agentes especializados', () => {
  assert.equal(AGENTS.length, 6)
  assert.ok(getAgent('reasoning'))
  assert.ok(getAgent('research'))
  assert.ok(getAgent('programming'))
  assert.ok(getAgent('communication'))
  assert.ok(getAgent('audit'))
  assert.ok(getAgent('synthesis'))
})

test('roteador identifica programação', () => {
  assert.equal(classifyTask('Crie uma API em TypeScript'), 'programming')
})

test('roteador identifica pesquisa', () => {
  assert.equal(classifyTask('Pesquise informações sobre o assunto'), 'research')
})

test('roteador identifica comunicação', () => {
  assert.equal(classifyTask('Escreva um email profissional'), 'communication')
})

test('roteador usa raciocínio como padrão', () => {
  assert.equal(classifyTask('Explique como funciona a gravidade'), 'reasoning')
})

test('seleção inclui auditoria e síntese', () => {
  const agents = selectAgents('Crie um aplicativo')
  assert.deepEqual(agents, ['programming', 'audit', 'synthesis'])
})

test('orquestrador executa agentes e consolida resposta', async () => {
  const calls: GenerateOptions[] = []

  const provider: AIProvider = {
    name: 'mock',
    model: 'mock-model',
    async generate(options): Promise<GenerateResult> {
      calls.push(options)

      return {
        text: options.system?.includes('sintetizador central')
          ? 'Resposta final consolidada.'
          : 'Análise do agente concluída.',
        provider: 'mock',
        model: 'mock-model'
      }
    }
  }

  const result = await runOrchestration(
    provider,
    'Crie um aplicativo completo com arquitetura e implementação detalhada'
  )

  assert.equal(result.text, 'Resposta final consolidada.')
  assert.equal(result.complexity, 'complex')
  assert.ok(result.executions >= 4)
  assert.ok(result.agents.includes('programming'))
  assert.ok(result.agents.includes('audit'))
  assert.ok(result.agents.includes('synthesis'))
  assert.equal(calls.length, result.executions)
  assert.equal(result.provider, 'mock')
})
