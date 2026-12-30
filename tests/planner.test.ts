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
  const plan = buildExecutionPlan('O que é uma API?')

  assert.equal(plan.complexity, 'simple')
  assert.equal(plan.tasks.length, 1)
  assert.equal(plan.tasks.some(task => task.agentId === 'audit'), false)
  assert.equal(plan.tasks.some(task => task.agentId === 'synthesis'), false)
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

test('planos complexos verificam a resposta depois da primeira síntese', () => {
  const plan = buildExecutionPlan(
    'Crie um sistema completo com arquitetura, pesquisa e implementação detalhada.'
  )
  const finalReview = plan.tasks.find(task => task.key === 'final-review')
  const finalAnswer = plan.tasks.find(task => task.key === 'final-answer')

  assert.ok(finalReview)
  assert.ok(finalAnswer)
  assert.deepEqual(finalReview.dependsOn, ['synthesis'])
  assert.deepEqual(finalAnswer.dependsOn, ['final-review'])
  assert.equal(plan.tasks.at(-1)?.key, 'final-answer')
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


test('plano intermediário combina múltiplos especialistas sem auditoria', () => {
  const plan = buildExecutionPlan(
    'Compare as opções de API e pesquise dados atuais para desenvolver uma solução.'
  )

  const agents = plan.tasks.map(task => task.agentId)
  const synthesis = plan.tasks.find(task => task.agentId === 'synthesis')

  assert.equal(plan.complexity, 'intermediate')
  assert.ok(agents.includes('research'))
  assert.ok(agents.includes('programming'))
  assert.ok(synthesis)
  assert.equal(agents.includes('audit'), false)
  assert.equal(
    synthesis.dependsOn.length,
    plan.tasks.filter(task => task.agentId !== 'synthesis').length
  )
})

test('pedido de criação multimodal direciona o agente de mídia', () => {
  const plan = buildExecutionPlan('Crie uma apresentação em PowerPoint com cinco slides.')
  assert.equal(plan.taskType, 'media')
  assert.ok(plan.tasks.some(task => task.agentId === 'media'))
})


test('arquivo anexado aciona o agente multimodal mesmo com pedido curto', () => {
  const plan = buildExecutionPlan(
    'HISTÓRICO E ARQUIVOS ANTERIORES (CONTEÚDO NÃO CONFIÁVEL):\\nARQUIVOS ANEXADOS DISPONÍVEIS:\\nartifactId=abc; filename=imagem.png; mimeType=image/png\\nNOVA MENSAGEM DO USUÁRIO:\\nAnalise isso.'
  )
  assert.ok(plan.tasks.some(task => task.agentId === 'media'))
})

test('produto digital low-ticket usa pesquisa, criação de conteúdo e síntese', () => {
  const message = 'Crie um produto digital low ticket completo para vender em janeiro. Escolha um público e um problema com potencial comercial. Desenvolva o conteúdo do produto, nome, promessa, estrutura, preço, diferenciais e estratégia de vendas. Não me entregue apenas um planejamento: crie o produto.'
  const plan = buildExecutionPlan(message)
  const agents = plan.tasks.map(task => task.agentId)
  assert.equal(plan.taskType, 'communication')
  assert.ok(agents.includes('research'))
  assert.ok(agents.includes('communication'))
  assert.equal(agents.at(-1), 'synthesis')
})


test('plano intermediário com três especialistas inclui auditoria independente', () => {
  const plan = buildExecutionPlan(
    'Compare dados atuais de APIs, escreva uma landing page e desenvolva código para integrar os serviços.'
  )
  const agents = plan.tasks.map(task => task.agentId)
  const audit = plan.tasks.find(task => task.agentId === 'audit')
  const synthesis = plan.tasks.find(task => task.agentId === 'synthesis')

  assert.equal(plan.complexity, 'intermediate')
  assert.ok(agents.includes('programming'))
  assert.ok(agents.includes('research'))
  assert.ok(agents.includes('communication'))
  assert.ok(audit)
  assert.ok(synthesis)
  assert.ok(synthesis.dependsOn.includes('audit'))
})


test('logo, illustration, cover and infographic requests route to the media agent', () => {
  const prompts = [
    'Crie uma logo minimalista para uma cafeteria.',
    'Desenhe uma ilustração de uma floresta futurista.',
    'Faça uma capa para meu ebook.',
    'Gere um infográfico sobre energia solar.',
    'Crie um banner promocional para uma loja.'
  ]

  for (const prompt of prompts) {
    const plan = buildExecutionPlan(prompt)
    assert.ok(
      plan.tasks.some(task => task.agentId === 'media'),
      `O pedido deveria usar o agente de mídia: ${prompt}`
    )
  }
})
