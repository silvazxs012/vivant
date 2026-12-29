import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceStore, buildWorkspaceConversationContext } from '../src/workspace/store.js'

test('lists recent workspaces without exposing conversation messages', () => {
  const store = new WorkspaceStore(':memory:')
  try {
    const first = store.createWorkspace('Primeira tarefa')
    const second = store.createWorkspace('Segunda tarefa')
    const rows = store.listWorkspaces()
    assert.equal(rows.length, 2)
    assert.ok(rows.some((row: any) => row.id === first))
    assert.ok(rows.some((row: any) => row.id === second))
    assert.equal(Object.hasOwn(rows[0] as object, 'messages'), false)
  } finally {
    store.close()
  }
})

test('rejects invalid workspace history limits', () => {
  const store = new WorkspaceStore(':memory:')
  try {
    assert.throws(() => store.listWorkspaces(0), /limite/)
    assert.throws(() => store.listWorkspaces(101), /limite/)
  } finally {
    store.close()
  }
})

test('keeps multiple conversations isolated and restores each message history', () => {
  const store = new WorkspaceStore(':memory:')
  try {
    const first = store.createWorkspace('Primeira conversa')
    const second = store.createWorkspace('Segunda conversa')
    store.addMessage(first, 'user', 'Contexto da primeira conversa')
    store.addMessage(first, 'assistant', 'Resposta da primeira conversa')
    store.addMessage(second, 'user', 'Contexto da segunda conversa')
    const restoredFirst = store.getWorkspace(first)
    const restoredSecond = store.getWorkspace(second)
    assert.equal(restoredFirst?.messages.length, 2)
    assert.equal(restoredFirst?.messages[0].content, 'Contexto da primeira conversa')
    assert.equal(restoredSecond?.messages.length, 1)
    assert.equal(restoredSecond?.messages[0].content, 'Contexto da segunda conversa')
    assert.notEqual(first, second)
  } finally {
    store.close()
  }
})


test('restores user and assistant turns but excludes internal agent messages', () => {
  const context = buildWorkspaceConversationContext([
    { sender: 'user', content: 'Crie uma oferta.' },
    { sender: 'agent', agent_id: 'research', content: 'Nota interna da pesquisa.' },
    { sender: 'assistant', agent_id: 'synthesis', content: 'Aqui está a oferta completa.' }
  ])

  assert.match(context, /USUÁRIO: Crie uma oferta\\./)
  assert.match(context, /VIVANT: Aqui está a oferta completa\\./)
  assert.doesNotMatch(context, /Nota interna da pesquisa/)
  assert.doesNotMatch(context, /AGENTE research/)
})
