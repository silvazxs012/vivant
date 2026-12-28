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

test('workspace stores binary artifacts scoped to a conversation', () => {
  const store = new WorkspaceStore(':memory:')
  const workspaceId = store.createWorkspace('Arquivo de teste')
  const bytes = Buffer.from('conteúdo de teste')
  const artifact = store.createArtifact(workspaceId, 'anexo.txt', 'text/plain', bytes)
  const loaded = store.getArtifact(workspaceId, artifact.id)
  const workspace = store.getWorkspace(workspaceId)
  assert.ok(loaded)
  assert.equal(loaded.filename, 'anexo.txt')
  assert.equal(loaded.content.toString('utf8'), 'conteúdo de teste')
  assert.equal(store.getArtifact('outra-conversa', artifact.id), null)
  assert.equal(workspace?.artifacts.length, 1)
  assert.equal(workspace?.artifacts[0].id, artifact.id)
  store.close()
})

test('workspace rejects unsafe artifact metadata and oversized content', () => {
  const store = new WorkspaceStore(':memory:')
  const workspaceId = store.createWorkspace('Teste')
  assert.throws(() => store.createArtifact(workspaceId, '../segredo.txt', 'text/plain', Buffer.from('x')))
  assert.throws(() => store.createArtifact(workspaceId, 'arquivo', 'invalid', Buffer.from('x')))
  assert.throws(() => store.createArtifact(workspaceId, 'vazio.txt', 'text/plain', Buffer.alloc(0)))
  store.close()
})

test('workspace limits artifact count and total storage per conversation', () => {
  const store = new WorkspaceStore(':memory:')
  const workspaceId = store.createWorkspace('Quota de anexos')
  for (let index = 0; index < 50; index++) {
    store.createArtifact(workspaceId, `arquivo-${index}.txt`, 'text/plain', Buffer.from('x'))
  }
  assert.throws(
    () => store.createArtifact(workspaceId, 'arquivo-extra.txt', 'text/plain', Buffer.from('x')),
    /limite de 50 arquivos/
  )
  store.close()
})

test('workspace removes artifacts by workspace scope', () => {
 const store = new WorkspaceStore(':memory:')
 const id = store.createWorkspace('cleanup')
 const artifact = store.createArtifact(id, 'file.txt', 'text/plain', Buffer.from('x'))
 assert.equal(store.deleteArtifact('other', artifact.id), false)
 assert.equal(store.deleteArtifact(id, artifact.id), true)
 assert.equal(store.getArtifact(id, artifact.id), null)
 store.close()
})
