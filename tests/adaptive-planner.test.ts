import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildAdaptiveExecutionPlan } from '../src/orchestrator/adaptive-planner.js'

test('uses semantic specialist selection for complex requests and adds audit plus synthesis', async () => {
  let called = false
  const plan = await buildAdaptiveExecutionPlan(
    'Construa um sistema completo e complexo com pesquisa de mercado, aplicação web e identidade visual integrada.',
    async (message, system) => {
      called = true
      assert.match(message, /SOLICITAÇÃO ORIGINAL/)
      assert.match(system, /planejador/)
      return JSON.stringify({
        confidence: 0.9,
        specialists: [
          { key: 'research', agentId: 'research', description: 'Pesquisar mercado, concorrentes e evidências atuais.', dependsOn: [] },
          { key: 'programming', agentId: 'programming', description: 'Projetar a aplicação web e seus componentes técnicos.', dependsOn: ['research'] },
          { key: 'media', agentId: 'media', description: 'Criar a identidade visual e os recursos gráficos.', dependsOn: [] }
        ]
      })
    }
  )

  assert.equal(called, true)
  assert.equal(plan.complexity, 'complex')
  assert.deepEqual(plan.tasks.map(task => task.agentId), [
    'research', 'programming', 'media', 'audit', 'synthesis', 'audit', 'synthesis'
  ])
  assert.deepEqual(plan.tasks.at(-2)?.dependsOn, ['synthesis'])
  assert.deepEqual(plan.tasks.at(-1)?.dependsOn, ['final-review'])
})

test('uses semantic planning for intermediate multi-domain requests without overbuilding', async () => {
  const plan = await buildAdaptiveExecutionPlan(
    'Compare duas arquiteturas e recomende uma solução para um aplicativo com análise de dados.',
    async () => JSON.stringify({
      confidence: 0.85,
      specialists: [
        { key: 'reasoning', agentId: 'reasoning', description: 'Comparar as arquiteturas e explicitar os critérios de decisão.', dependsOn: [] },
        { key: 'programming', agentId: 'programming', description: 'Avaliar viabilidade técnica e componentes de implementação.', dependsOn: ['reasoning'] }
      ]
    })
  )

  assert.equal(plan.complexity, 'intermediate')
  assert.deepEqual(plan.tasks.map(task => task.agentId), [
    'reasoning', 'programming', 'synthesis'
  ])
})


test('falls back to deterministic planning when semantic planning confidence is below threshold', async () => {
  const plan = await buildAdaptiveExecutionPlan(
    'Desenvolva um sistema completo, integrado e complexo de gestão empresarial do zero com requisitos ainda ambíguos.',
    async () => JSON.stringify({
      confidence: 0.4,
      specialists: [
        { key: 'reasoning', agentId: 'reasoning', description: 'Tentar interpretar requisitos que ainda não foram esclarecidos.', dependsOn: [] }
      ]
    })
  )

  assert.match(plan.reasoning, /Plano complexo:/)
})

test('does not invoke an adaptive model for simple requests', async () => {
  let called = false
  const plan = await buildAdaptiveExecutionPlan('Quanto é 2 + 2?', async () => {
    called = true
    return '{}'
  })
  assert.equal(called, false)
  assert.equal(plan.complexity, 'simple')
})

test('rejects unknown agents, duplicate agents and excessive specialists', async () => {
  const invalidPlans = [
    { specialists: [{ key: 'executor', agentId: 'executor', description: 'Executar qualquer coisa fora do catálogo.', dependsOn: [] }] },
    { specialists: [
      { key: 'research-one', agentId: 'research', description: 'Pesquisar fontes e dados confiáveis.', dependsOn: [] },
      { key: 'research-two', agentId: 'research', description: 'Pesquisar novamente o mesmo tema.', dependsOn: ['research-one'] }
    ] },
    { specialists: [
      { key: 'first', agentId: 'research', description: 'Pesquisar fontes e dados confiáveis.', dependsOn: ['second'] },
      { key: 'second', agentId: 'programming', description: 'Avaliar implementação técnica e arquitetura.', dependsOn: ['first'] }
    ] },
    { specialists: [
      { key: 'first', agentId: 'research', description: 'Pesquisar fontes e dados confiáveis.', dependsOn: ['missing'] }
    ] },
    { specialists: Array.from({ length: 6 }, (_, index) => ({
      key: `specialist-${index}`,
      agentId: ['reasoning', 'research', 'programming', 'communication', 'media', 'audit'][index],
      description: 'Executar análise especializada para a tarefa.',
      dependsOn: []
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
  const message = 'Desenvolva uma arquitetura completa do zero com múltiplos módulos.'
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
    'Desenvolva uma arquitetura completa do zero.',
    async () => '{}',
    controller.signal
  ), /cancelled/)
})
