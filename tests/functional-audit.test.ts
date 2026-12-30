import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { AGENTS } from '../src/agents/catalog.js'
import { classifyTask } from '../src/orchestrator/router.js'
import { assessComplexity, buildExecutionPlan } from '../src/orchestrator/planner.js'
import { runOrchestration } from '../src/orchestrator/index.js'
import type { AIProvider, GenerateOptions, GenerateResult } from '../src/providers/types.js'
import { MemoryStore } from '../src/memory/store.js'
import { MemoryRetriever } from '../src/memory/retrieval.js'
import { WorkspaceStore } from '../src/workspace/store.js'
import { ToolRegistry } from '../src/tools/registry.js'
import { registerProjectTools } from '../src/tools/project.js'
import { app } from '../src/app.js'

test('catálogo e roteador cobrem os cinco tipos de tarefa e agentes especiais', () => {
  assert.deepEqual(
    AGENTS.map(agent => agent.id),
    ['reasoning', 'research', 'programming', 'communication', 'media', 'audit', 'synthesis']
  )
  assert.equal(classifyTask('Implemente uma API em TypeScript'), 'programming')
  assert.equal(classifyTask('Pesquise fontes e dados atuais'), 'research')
  assert.equal(classifyTask('Escreva um roteiro de apresentação'), 'communication')
  assert.equal(classifyTask('Explique a lógica por trás do problema'), 'reasoning')
  assert.equal(classifyTask('Crie um vídeo com narração'), 'media')
})

test('plano complexo tem dependências ordenadas, auditoria e síntese', () => {
  const message = 'Desenvolva um sistema completo com arquitetura complexa e integração ponta a ponta, pesquise fontes e implemente uma API TypeScript'
  assert.equal(assessComplexity(message), 'complex')

  const plan = buildExecutionPlan(message)
  const keys = new Set(plan.tasks.map(task => task.key))

  assert.ok(plan.tasks.some(task => task.agentId === 'reasoning'))
  assert.ok(plan.tasks.some(task => task.agentId === 'research'))
  assert.ok(plan.tasks.some(task => task.agentId === 'programming'))
  assert.ok(plan.tasks.some(task => task.agentId === 'audit'))
  assert.ok(plan.tasks.some(task => task.agentId === 'synthesis'))

  for (const [index, task] of plan.tasks.entries()) {
    assert.ok(task.key)
    assert.equal(keys.size, plan.tasks.length)
    for (const dependency of task.dependsOn) {
      assert.ok(keys.has(dependency))
      assert.ok(plan.tasks.findIndex(item => item.key === dependency) < index)
    }
  }

  const audit = plan.tasks.find(task => task.agentId === 'audit')!
  const synthesis = plan.tasks.find(task => task.agentId === 'synthesis')!
  assert.equal(audit.dependsOn.length, 3)
  assert.ok(synthesis.dependsOn.includes(audit.key))
})

test('memória persiste após reabrir SQLite e mantém índice de busca íntegro', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vivant-memory-persistence-'))
  const path = join(root, 'memory.sqlite')

  try {
    const first = new MemoryStore(path)
    const created = first.create({
      title: 'Projeto Aurora',
      content: 'Memoria persistente de verificacao funcional aurora.',
      kind: 'semantic',
      tags: ['auditoria', 'persistencia']
    })
    assert.equal(first.verifyIntegrity().ok, true)
    first.close()

    const reopened = new MemoryStore(path)
    try {
      assert.equal(reopened.get(created.id)?.content, 'Memoria persistente de verificacao funcional aurora.')
      assert.equal(reopened.search('aurora verificacao').length, 1)
      assert.equal(reopened.verifyIntegrity().ok, true)
    } finally {
      reopened.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('recuperação de memória respeita escopo global, agente e workspace', () => {
  const store = new MemoryStore(':memory:')
  try {
    store.create({
      title: 'Aurora persistencia global',
      content: 'aurora persistencia contexto compartilhado',
      kind: 'semantic'
    })
    store.create({
      title: 'Aurora persistencia programming',
      content: 'aurora persistencia contexto especializado',
      kind: 'procedural',
      scope: 'agent',
      scopeId: 'programming'
    })
    store.create({
      title: 'Aurora persistencia research',
      content: 'aurora persistencia contexto restrito',
      kind: 'episodic',
      scope: 'agent',
      scopeId: 'research'
    })
    store.create({
      title: 'Aurora persistencia workspace',
      content: 'aurora persistencia contexto temporario',
      kind: 'episodic',
      scope: 'workspace',
      scopeId: 'workspace-123'
    })

    const retriever = new MemoryRetriever(store)
    const result = retriever.retrieve('aurora persistencia', {
      agentId: 'programming',
      workspaceId: 'workspace-123'
    })
    const contents = result.memories.map(item => item.memory.content)

    assert.equal(result.totalFound, 3)
    assert.ok(contents.some(value => value.includes('compartilhado')))
    assert.ok(contents.some(value => value.includes('especializado')))
    assert.ok(contents.some(value => value.includes('temporario')))
    assert.ok(contents.every(value => !value.includes('restrito')))
    assert.ok(result.context.length > 0)
  } finally {
    store.close()
  }
})

test('orquestração injeta memória e persiste plano, tarefas e mensagens no workspace', async () => {
  const memory = new MemoryStore(':memory:')
  const workspace = new WorkspaceStore(':memory:')
  const seen: GenerateOptions[] = []

  memory.create({
    title: 'Compare projeto aurora',
    content: 'compare projeto aurora com contexto de memória persistente',
    kind: 'semantic'
  })

  const provider: AIProvider = {
    name: 'mock-functional-audit',
    model: 'mock-functional-model',
    async generate(options): Promise<GenerateResult> {
      seen.push(options)
      return {
        text: options.system?.includes('sintetizador central')
          ? 'Síntese funcional concluída.'
          : 'Análise especializada concluída.',
        provider: this.name,
        model: this.model
      }
    }
  }

  try {
    const result = await runOrchestration(
      provider,
      'Compare projeto aurora',
      undefined,
      workspace,
      new MemoryRetriever(memory)
    )

    assert.equal(result.text, 'Síntese funcional concluída.')
    assert.deepEqual(result.skillsUsed, {})
    assert.ok(result.workspaceId)
    assert.ok(seen.some(options =>
      (options.message + '\n' + (options.system || '')).includes('contexto de memória persistente')
    ))

    const record = workspace.getWorkspace(result.workspaceId!)
    assert.ok(record)
    assert.equal((record.workspace as { status: string }).status, 'completed')
    assert.ok(record.plan)
    assert.equal(record.tasks.length, result.executions)
    assert.ok(record.messages.some((item: any) => item.sender === 'user'))
    assert.ok(record.messages.some((item: any) => item.sender === 'assistant'))
    assert.ok(record.tasks.every((item: any) => item.status === 'completed'))
  } finally {
    memory.close()
    workspace.close()
  }
})

test('ferramenta de escrita de projeto permanece ausente por padrão', () => {
  const registry = new ToolRegistry()
  registerProjectTools(registry, { allowWrite: false })

  const programmingTools = registry.listForAgent('programming')
  assert.ok(programmingTools.some(tool => tool.name === 'project.read'))
  assert.ok(programmingTools.some(tool => tool.name === 'project.check'))
  assert.ok(!programmingTools.some(tool => tool.name === 'project.write'))
  assert.ok(!registry.listForAgent('research').some(tool => tool.name === 'project.write'))
})

test('API exige Bearer token quando chave está configurada e limita corpo', async () => {
  const keys = [
    'VIVANT_API_KEY',
    'GROQ_API_KEY',
    'GROQ_MODEL',
    'GROQ_FREE_TIER_CONFIRMED',
    'OPENROUTER_API_KEY',
    'OPENROUTER_MODEL',
    'OPENROUTER_FREE_TIER_CONFIRMED'
  ] as const
  const previous = new Map(keys.map(key => [key, process.env[key]]))

  try {
    process.env.VIVANT_API_KEY = 'functional-audit-secret-key-at-least-32'
    for (const key of keys.slice(1)) delete process.env[key]

    const unauthorized = await app.fetch(new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'teste' })
    }))
    assert.equal(unauthorized.status, 401)

    const oversized = await app.fetch(new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer functional-audit-secret-key-at-least-32'
      },
      body: JSON.stringify({ message: 'x'.repeat(70000) })
    }))
    assert.equal(oversized.status, 413)

    const authorized = await app.fetch(new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer functional-audit-secret-key-at-least-32'
      },
      body: JSON.stringify({ message: 'teste' })
    }))
    assert.equal(authorized.status, 503)

    const agents = await app.fetch(new Request('http://localhost/api/agents'))
    assert.equal(agents.status, 200)
    const payload = await agents.json() as { agents: Array<{ id: string }> }
    assert.equal(payload.agents.length, 7)
  } finally {
    for (const key of keys) {
      const value = previous.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
