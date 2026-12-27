import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  readFileSync,
  existsSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/memory/store.js'
import { MemoryMarkdown } from '../src/memory/markdown.js'

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'vivant-markdown-'))
  const store = new MemoryStore(':memory:')
  const markdown = new MemoryMarkdown(store, join(dir, 'notes'))
  return { dir, store, markdown }
}

test('exporta memória como Markdown com frontmatter completo', () => {
  const { dir, store, markdown } = setup()

  try {
    const memory = store.create({
      title: 'Arquitetura da VIVANT',
      content: 'Memória coletiva compartilhada.',
      kind: 'semantic',
      sourceType: 'test',
      sourceRef: 'test:architecture',
      confidence: 0.95,
      tags: ['vivant', 'arquitetura']
    })

    const path = markdown.sync(memory.id)
    const content = readFileSync(path, 'utf8')

    assert.match(content, /^---\nschema_version: 1/m)
    assert.match(content, new RegExp(`id: "${memory.id}"`))
    assert.match(content, /title: "Arquitetura da VIVANT"/)
    assert.match(content, /kind: semantic/)
    assert.match(content, /scope: global/)
    assert.match(content, /source_type: "test"/)
    assert.match(content, /confidence: 0.95/)
    assert.match(content, /tags: \["vivant","arquitetura"\]/)
    assert.match(content, /Memória coletiva compartilhada\./)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('atualiza a projeção a partir dos dados oficiais do SQLite', () => {
  const { dir, store, markdown } = setup()

  try {
    const memory = store.create({
      title: 'Título original',
      content: 'Conteúdo original.',
      kind: 'semantic'
    })

    const path = markdown.sync(memory.id)
    const original = readFileSync(path, 'utf8')

    store.archive(memory.id)
    markdown.sync(memory.id)

    const updated = readFileSync(path, 'utf8')

    assert.notEqual(updated, original)
    assert.match(updated, /status: archived/)
    assert.match(updated, /Título original/)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('não permite identificadores inválidos ou traversal', () => {
  const { dir, store, markdown } = setup()

  try {
    assert.throws(() => markdown.sync('../outside'))
    assert.throws(() => markdown.remove('../../outside'))
    assert.throws(() => markdown.sync('invalid-id'))
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('remover Markdown não apaga a memória do SQLite', () => {
  const { dir, store, markdown } = setup()

  try {
    const memory = store.create({
      title: 'Memória preservada',
      content: 'O banco continua sendo a fonte oficial.',
      kind: 'semantic'
    })

    const path = markdown.sync(memory.id)
    assert.equal(existsSync(path), true)

    markdown.remove(memory.id)

    assert.equal(existsSync(path), false)
    assert.equal(store.get(memory.id)?.title, 'Memória preservada')
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('remoção de projeção inexistente é segura', () => {
  const { dir, store, markdown } = setup()

  try {
    const memory = store.create({
      title: 'Sem arquivo',
      content: 'Ainda não exportada.',
      kind: 'semantic'
    })

    assert.doesNotThrow(() => markdown.remove(memory.id))
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
