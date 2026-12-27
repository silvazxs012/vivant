import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceStore } from '../src/workspace/store.js'

test('workspace persiste mensagens, tarefas e decisões', () => {
  const store = new WorkspaceStore(':memory:')

  const id = store.createWorkspace('Teste do workspace')
  store.addMessage(id, 'user', 'Olá')
  const task = store.createTask(id, 'reasoning', 'Analisar pedido')
  store.updateTask(task, 'completed', 'Análise concluída')
  store.addMessage(id, 'agent', 'Análise concluída', 'reasoning')
  store.addDecision(id, 'Continuar', 'Teste aprovado')
  store.completeWorkspace(id)

  const result = store.getWorkspace(id)

  assert.ok(result)
  assert.equal(result.workspace.original_message, 'Teste do workspace')
  assert.equal(result.workspace.status, 'completed')
  assert.equal(result.messages.length, 2)
  assert.equal(result.tasks.length, 1)
  assert.equal(result.tasks[0].status, 'completed')
  assert.equal(result.decisions.length, 1)

  store.close()
})

test('workspace inexistente retorna null', () => {
  const store = new WorkspaceStore(':memory:')
  assert.equal(store.getWorkspace('inexistente'), null)
  store.close()
})
