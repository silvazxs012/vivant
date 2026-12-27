import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  existsSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/memory/store.js'
import { MemoryMarkdown } from '../src/memory/markdown.js'
import { MemoryLifecycle } from '../src/memory/lifecycle.js'

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'vivant-lifecycle-'))
  const store = new MemoryStore(':memory:')
  const markdown = new MemoryMarkdown(store, join(dir, 'notes'))
  const lifecycle = new MemoryLifecycle(store, markdown)

  return {
    dir,
    store,
    markdown,
    lifecycle,
    close() {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('arquivamento atualiza SQLite e Markdown', () => {
  const ctx = setup()

  try {
    const memory = ctx.store.create({
      title: 'Memória arquivável',
      content: 'Conteúdo preservado.',
      kind: 'semantic'
    })

    const path = ctx.markdown.sync(memory.id)
    const result = ctx.lifecycle.archive(memory.id)

    assert.equal(result.memory.status, 'archived')
    assert.equal(result.markdownSynced, true)
    assert.equal(ctx.store.search('conteúdo preservado').length, 0)
    assert.equal(existsSync(path), true)
  } finally {
    ctx.close()
  }
})

test('exclusão coordenada remove SQLite, relações e Markdown', () => {
  const ctx = setup()

  try {
    const first = ctx.store.create({
      title: 'Memória para excluir',
      content: 'Conteúdo removível.',
      kind: 'semantic'
    })

    const second = ctx.store.create({
      title: 'Memória relacionada',
      content: 'Outro conteúdo.',
      kind: 'semantic'
    })

    ctx.store.link(first.id, second.id, 'related_to')
    const path = ctx.markdown.sync(first.id)

    const result = ctx.lifecycle.delete(first.id)

    assert.equal(result.deleted, true)
    assert.equal(result.markdownRemoved, true)
    assert.equal(ctx.store.get(first.id), null)
    assert.equal(ctx.store.getLinks(second.id).length, 0)
    assert.equal(existsSync(path), false)
  } finally {
    ctx.close()
  }
})

test('exclusão de memória inexistente é segura', () => {
  const ctx = setup()

  try {
    const result = ctx.lifecycle.delete(
      '00000000-0000-4000-8000-000000000000'
    )

    assert.deepEqual(result, {
      deleted: false,
      markdownRemoved: false
    })
  } finally {
    ctx.close()
  }
})

test('reconstrói FTS5 sem perder memórias ativas ou arquivadas', () => {
  const ctx = setup()

  try {
    const active = ctx.store.create({
      title: 'Conhecimento ativo',
      content: 'Conteúdo ativo indexado.',
      kind: 'semantic'
    })

    const archived = ctx.store.create({
      title: 'Conhecimento arquivado',
      content: 'Conteúdo arquivado indexado.',
      kind: 'episodic'
    })

    ctx.store.archive(archived.id)
    ctx.store.rebuildSearchIndex()

    assert.equal(ctx.store.search('conteúdo ativo').length, 1)
    assert.equal(ctx.store.search('conteúdo arquivado').length, 0)
    assert.equal(ctx.store.get(active.id)?.status, 'active')
    assert.equal(ctx.store.get(archived.id)?.status, 'archived')
    assert.equal(ctx.store.verifyIntegrity().ok, true)
  } finally {
    ctx.close()
  }
})

test('verifica integridade do banco e do índice de busca', () => {
  const ctx = setup()

  try {
    ctx.store.create({
      title: 'Integridade',
      content: 'Banco e índice consistentes.',
      kind: 'semantic'
    })

    const result = ctx.store.verifyIntegrity()

    assert.equal(result.ok, true)
    assert.deepEqual(result.sqliteIntegrity, ['ok'])
    assert.deepEqual(result.foreignKeyViolations, [])
    assert.deepEqual(result.missingFtsRecords, [])
    assert.deepEqual(result.staleFtsRecords, [])
    assert.equal(result.ftsError, null)
  } finally {
    ctx.close()
  }
})
