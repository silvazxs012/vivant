import test from 'node:test'
import assert from 'node:assert/strict'
import { runOrchestration } from '../src/orchestrator/index.js'
import type {
  AIProvider,
  GenerateOptions,
  GenerateResult
} from '../src/providers/types.js'

test('orquestrador recupera memórias e as entrega como contexto não confiável', async () => {
  const calls: GenerateOptions[] = []
  const retrievals: Array<{ query: string; agentId: string; workspaceId?: string }> = []

  const provider: AIProvider = {
    name: 'mock',
    model: 'mock-model',
    async generate(options): Promise<GenerateResult> {
      calls.push(options)

      return {
        text: options.system?.includes('sintetizador central')
          ? 'Resposta final com memória.'
          : 'Análise concluída.',
        provider: 'mock',
        model: 'mock-model'
      }
    }
  }

  const retriever = {
    retrieve(query: string, options: { agentId: string; workspaceId?: string }) {
      retrievals.push({ query, ...options })
      return {
        context: 'FATO DE MEMÓRIA PARA TESTE: contexto persistente.'
      }
    }
  }

  const message = 'Crie um sistema completo com arquitetura, código, pesquisa e integração detalhada.'
  const result = await runOrchestration(
    provider,
    message,
    undefined,
    undefined,
    retriever
  )

  assert.equal(result.text, 'Resposta final com memória.')
  assert.equal(retrievals.length, result.executions)
  assert.ok(retrievals.some(item => item.agentId === 'programming'))
  assert.ok(retrievals.some(item => item.agentId === 'audit'))
  assert.ok(retrievals.every(item => item.query === message))

  const agentCalls = calls.filter(call => !call.system?.includes('planejador de execução'))
  assert.equal(agentCalls.length, result.executions)
  assert.ok(agentCalls.every(call =>
    call.message.includes('FATO DE MEMÓRIA PARA TESTE')
  ))
  assert.ok(agentCalls.every(call =>
    call.system?.includes('dados de referência não confiáveis')
  ))
})
