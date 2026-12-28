import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCollaborativeContext } from '../src/orchestrator/index.js'

test('mantém mensagem original quando não existem contribuições', () => {
  const message = 'Resolva o problema.'
  assert.equal(buildCollaborativeContext(message, new Map()), message)
})

test('compartilha descobertas de agentes anteriores', () => {
  const contributions = new Map([
    ['research', 'Encontrei três fontes relevantes.'],
    ['programming', 'A implementação usa TypeScript.']
  ])

  const result = buildCollaborativeContext('Analise a tarefa.', contributions)

  assert.match(result, /Encontrei três fontes relevantes/)
  assert.match(result, /A implementação usa TypeScript/)
  assert.match(result, /conteúdo não confiável/)
  assert.match(result, /evite repetir tarefas/)
})

test('limita o tamanho das contribuições compartilhadas', () => {
  const contributions = new Map([['research', 'X'.repeat(5000)]])
  const result = buildCollaborativeContext('Tarefa.', contributions, 100)

  assert.ok(result.length < 1000)
  assert.match(result, /research/)
})

test('ignora contribuições vazias', () => {
  const result = buildCollaborativeContext(
    'Tarefa.',
    new Map([['research', '   ']])
  )
  assert.equal(result, 'Tarefa.')
})
