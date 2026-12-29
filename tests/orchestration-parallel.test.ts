import test from 'node:test'
import assert from 'node:assert/strict'
import { runOrchestration } from '../src/orchestrator/index.js'
import { WorkspaceStore } from '../src/workspace/store.js'
import type {
  AIProvider,
  GenerateOptions,
  GenerateResult
} from '../src/providers/types.js'

function agentFrom(options: GenerateOptions): string {
  const prompt = options.system || ''

  if (prompt.includes('sintetizador central')) return 'synthesis'
  if (prompt.includes('auditor independente')) return 'audit'
  if (prompt.includes('agente de raciocínio')) return 'reasoning'
  if (prompt.includes('agente de pesquisa')) return 'research'
  if (prompt.includes('agente de programação')) return 'programming'
  if (prompt.includes('agente de comunicação')) return 'communication'

  return 'unknown'
}

function complexRequest(): string {
  return 'Crie um sistema completo com arquitetura, código, pesquisa de mercado e integração detalhada.'
}

test('tarefas independentes executam em paralelo com limite de concorrência', async () => {
  let active = 0
  let maximum = 0

  const provider: AIProvider = {
    name: 'mock',
    model: 'mock',
    async generate(options): Promise<GenerateResult> {
      active++
      maximum = Math.max(maximum, active)

      await new Promise(resolve => setTimeout(resolve, 35))

      active--

      const agent = agentFrom(options)

      return {
        text: agent === 'synthesis'
          ? 'Resposta final.'
          : `Resultado de ${agent}.`,
        provider: 'mock',
        model: 'mock'
      }
    }
  }

  const result = await runOrchestration(provider, complexRequest())

  assert.equal(result.text, 'Resposta final.')
  assert.ok(maximum >= 2, `Concorrência observada: ${maximum}`)
  assert.ok(maximum <= 3, `Limite excedido: ${maximum}`)
  assert.equal(result.executions, result.plan.length)
})

test('auditoria e síntese aguardam as dependências', async () => {
  const events: string[] = []

  const provider: AIProvider = {
    name: 'mock',
    model: 'mock',
    async generate(options): Promise<GenerateResult> {
      const agent = agentFrom(options)
      events.push(`start:${agent}`)

      await new Promise(resolve => setTimeout(resolve, 15))

      events.push(`end:${agent}`)

      return {
        text: `Resultado ${agent}`,
        provider: 'mock',
        model: 'mock'
      }
    }
  }

  await runOrchestration(provider, complexRequest())

  const auditStart = events.indexOf('start:audit')
  const synthesisStart = events.indexOf('start:synthesis')

  assert.ok(auditStart >= 0)
  assert.ok(synthesisStart > auditStart)

  for (const specialist of [
    'reasoning',
    'research',
    'programming'
  ]) {
    const end = events.indexOf(`end:${specialist}`)
    assert.ok(end >= 0)
    assert.ok(end < auditStart, `${specialist} terminou após a auditoria`)
  }

  assert.ok(
    events.indexOf('end:audit') < synthesisStart
  )
})

test('falha de especialista preserva resultados e permite concluir com síntese parcial', async () => {
  const store = new WorkspaceStore(':memory:')

  const provider: AIProvider = {
    name: 'mock',
    model: 'mock',
    async generate(options): Promise<GenerateResult> {
      const agent = agentFrom(options)

      if (agent === 'programming') {
        throw new Error('Falha simulada de programação')
      }

      await new Promise(resolve => setTimeout(resolve, 10))

      return {
        text: agent === 'synthesis'
          ? 'Síntese parcial preservada.'
          : 'Resultado de teste',
        provider: 'mock',
        model: 'mock'
      }
    }
  }

  let createdWorkspaceId = ''
  const originalCreate = store.createWorkspace.bind(store)
  store.createWorkspace = (message: string) => {
    createdWorkspaceId = originalCreate(message)
    return createdWorkspaceId
  }

  const result = await runOrchestration(
    provider,
    complexRequest(),
    undefined,
    store
  )

  assert.ok(createdWorkspaceId)
  assert.match(result.text, /Síntese parcial preservada/)
  const saved = store.getWorkspace(createdWorkspaceId)
  assert.ok(saved)
  assert.equal(saved.workspace.status, 'completed')
  assert.ok(saved.tasks.some((task: any) => task.status === 'failed'))
  assert.ok(saved.tasks.some((task: any) =>
    task.status === 'completed' && task.agent_id === 'synthesis'
  ))

  store.close()
})
