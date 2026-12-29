import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildAdaptiveExecutionPlan } from '../src/orchestrator/adaptive-planner.js'

test('uses semantic specialist selection for complex requests and adds audit plus synthesis', async () => {
  let called = false
  const plan = await buildAdaptiveExecutionPlan(
    'Construa um sistema completo com pesquisa de mercado, aplicação web e identidade visual integrada.',
    async (message, system) => {
      called = true
      assert.match(message, /SOLICITAÇÃO ORIGINAL/)
      assert.match(system, /planejador/)
      return JSON.stringify({
        specialists: [
          { agentId: 'research', description: 'Pesquisar mercado, concorrentes e evidências atuais.' },
          { agentId: 'programming', description: 'Projetar a aplicação web e seus componentes técnicos.' },
          { agentId: 'media', description: 'Criar a identidade visual e os recursos gráficos.' }
        ]
      })
    }
  )

  assert.equal(called, true)
  assert.equal(plan.complexity, 'complex')
  assert.deepEqual(plan.tasks.map(task => task.agentId), [
    'research', 'programming', 'media', 'audit', 'synthesis'
  ])
  assert.deepEqual(plan.tasks.at(-1)?.dependsOn, [
    'specialist-1', 'specialist-2', 'specialist-3', 'audit'
  ])
})

test('does not invoke an adaptive model for simple or intermediate requests', async () => {
  let called = false
  const plan = await buildAdaptiveExecutionPlan('Explique fotossíntese.', async () => {
    called = true
    return '{}'
  })
  assert.equal(called, false)
  assert.equal(plan.complexity, 'simple')
})

test('rejects unknown agents, duplicate agents and excessive specialists', async () => {
  const invalidPlans = [
    { specialists: [{ agentId: 'executor', description: 'Executar qualquer coisa fora do catálogo.' }] },
    { specialists: [
      { agentId: 'research', description: 'Pesquisar fontes e dados confiáveis.' },
      { agentId: 'research', description: 'Pesquisar novamente o mesmo tema.' }
    ] },
    { specialists: Array.from({ length: 6 }, (_, index) => ({
      agentId: ['reasoning', 'research', 'programming', 'communication', 'media', 'audit'][index],
      description: 'Executar análise especializada para a tarefa.'
    })) }
  ]

  for (const invalid of invalidPlans) {
    const plan = await buildAdaptiveExecutionPlan(
      'Desenvolva um sistema completo, integrado e complexo de gestão empresarial do zero.',
      async () => JSON.stringify(invalid)
    )
    assert.match(plan.reasoning, /Plano complexo:/)
  }
})

test('falls back to deterministic planning when model output is malformed or provider fails', async () => {
  const message = 'Desenvolva uma plataforma completa e integrada do zero com múltiplos módulos.'
  const malformed = await buildAdaptiveExecutionPlan(message, async () => 'not json')
  const unavailable = await buildAdaptiveExecutionPlan(message, async () => {
    throw new Error('provider unavailable')
  })

  assert.match(malformed.reasoning, /Plano complexo:/)
  assert.match(unavailable.reasoning, /Plano complexo:/)
})

test('propagates cancellation rather than silently falling back', async () => {
  const controller = new AbortController()
  controller.abort(new Error('cancelled'))
  await assert.rejects(buildAdaptiveExecutionPlan(
    'Desenvolva uma plataforma completa e integrada do zero.',
    async () => '{}',
    controller.signal
  ), /cancelled/)
})
