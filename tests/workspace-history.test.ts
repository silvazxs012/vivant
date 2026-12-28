import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceStore } from '../src/workspace/store.js'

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
