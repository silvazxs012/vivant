import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assessComplexity,
  buildExecutionPlan
} from '../src/orchestrator/planner.js'

test('pedido curto recebe plano simples', () => {
  assert.equal(assessComplexity('O que é inteligência artificial?'), 'simple')
})

test('pedido com análise recebe plano intermediário', () => {
  assert.equal(
    assessComplexity('Analise as vantagens e desvantagens dessa solução.'),
    'intermediate'
  )
})

test('pedido amplo recebe plano complexo', () => {
  assert.equal(
    assessComplexity(
      'Crie um sistema completo com arquitetura, integração e estratégia detalhada.'
    ),
    'complex'
  )
})

test('plano simples não adiciona auditoria desnecessária', () => {
  const plan = buildExecutionPlan('Explique o que é uma API')

  assert.equal(plan.complexity, 'simple')
  assert.equal(plan.tasks.at(-1)?.agentId, 'synthesis')
  assert.equal(plan.tasks.some(task => task.agentId === 'audit'), false)
})

test('plano complexo inclui especialistas, auditoria e síntese', () => {
  const plan = buildExecutionPlan(
    'Crie um sistema completo com arquitetura, código, pesquisa de mercado e integração detalhada.'
  )

  const agents = plan.tasks.map(task => task.agentId)

  assert.equal(plan.complexity, 'complex')
  assert.ok(agents.includes('programming'))
  assert.ok(agents.includes('reasoning'))
  assert.ok(agents.includes('research'))
  assert.ok(agents.includes('audit'))
  assert.equal(agents.at(-1), 'synthesis')
})

test('auditoria depende dos especialistas e síntese depende da auditoria', () => {
  const plan = buildExecutionPlan(
    'Crie um sistema completo com arquitetura e integração detalhada.'
  )

  const audit = plan.tasks.find(task => task.agentId === 'audit')
  const synthesis = plan.tasks.find(task => task.agentId === 'synthesis')

  assert.ok(audit)
  assert.ok(synthesis)
  assert.ok(audit.dependsOn.length > 0)
  assert.ok(synthesis.dependsOn.includes('audit'))
})
