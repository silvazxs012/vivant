import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '../src/memory/store.js'

function createStore() {
  return new MemoryStore(':memory:')
}

test('cria e recupera uma memória com proveniência', () => {
  const store = createStore()

  try {
    const memory = store.create({
      title: 'SQLite FTS5',
      content: 'SQLite possui suporte a busca textual FTS5.',
      kind: 'semantic',
      sourceType: 'test',
      sourceRef: 'test:fts5',
      confidence: 0.95,
      tags: ['sqlite', 'busca', 'sqlite']
    })

    assert.equal(memory.title, 'SQLite FTS5')
    assert.equal(memory.kind, 'semantic')
    assert.equal(memory.source_ref, 'test:fts5')
    assert.equal(memory.confidence, 0.95)
    assert.deepEqual(JSON.parse(memory.tags_json), ['sqlite', 'busca'])
    assert.equal(store.get(memory.id)?.id, memory.id)
  } finally {
    store.close()
  }
})

test('busca memórias usando FTS5', () => {
  const store = createStore()

  try {
    store.create({
      title: 'Arquitetura de agentes',
      content: 'Agentes colaboram compartilhando conhecimento.',
      kind: 'semantic'
    })

    store.create({
      title: 'Receita de bolo',
      content: 'Misture os ingredientes e asse.',
      kind: 'procedural'
    })

    const results = store.search('agentes conhecimento')

    assert.equal(results.length, 1)
    assert.equal(results[0].title, 'Arquitetura de agentes')
  } finally {
    store.close()
  }
})

test('separa memória global, de agente e de workspace', () => {
  const store = createStore()

  try {
    store.create({
      title: 'Global',
      content: 'Conhecimento compartilhado global.',
      kind: 'semantic'
    })

    store.create({
      title: 'Agente de pesquisa',
      content: 'Conhecimento exclusivo do agente de pesquisa.',
      kind: 'semantic',
      scope: 'agent',
      scopeId: 'research'
    })

    store.create({
      title: 'Workspace atual',
      content: 'Conhecimento desta execução.',
      kind: 'episodic',
      scope: 'workspace',
      scopeId: 'workspace-123'
    })

    assert.equal(
      store.search('conhecimento', { scope: 'agent', scopeId: 'research' }).length,
      1
    )

    assert.equal(
      store.search('conhecimento', { scope: 'workspace', scopeId: 'workspace-123' }).length,
      1
    )
  } finally {
    store.close()
  }
})

test('cria relações entre memórias e consulta backlinks', () => {
  const store = createStore()

  try {
    const first = store.create({
      title: 'Neural Workspace',
      content: 'Ambiente compartilhado de execução.',
      kind: 'semantic'
    })

    const second = store.create({
      title: 'Memória coletiva',
      content: 'Conhecimento persistente dos agentes.',
      kind: 'semantic'
    })

    store.link(first.id, second.id, 'supports')

    const links = store.getLinks(second.id)

    assert.equal(links.length, 1)
    assert.equal(links[0].source_title, 'Neural Workspace')
    assert.equal(links[0].target_title, 'Memória coletiva')
  } finally {
    store.close()
  }
})

test('rejeita confiança fora do intervalo permitido', () => {
  const store = createStore()

  try {
    assert.throws(() => store.create({
      title: 'Inválida',
      content: 'Conteúdo.',
      kind: 'semantic',
      confidence: 1.5
    }), /Confiança/)
  } finally {
    store.close()
  }
})

test('rejeita escopo sem identificador', () => {
  const store = createStore()

  try {
    assert.throws(() => store.create({
      title: 'Inválida',
      content: 'Conteúdo.',
      kind: 'semantic',
      scope: 'agent'
    }), /Identificador de escopo/)
  } finally {
    store.close()
  }
})

test('memória arquivada deixa de aparecer na busca', () => {
  const store = createStore()

  try {
    const memory = store.create({
      title: 'Memória temporária',
      content: 'Informação que será arquivada.',
      kind: 'episodic'
    })

    store.archive(memory.id)

    assert.equal(store.get(memory.id)?.status, 'archived')
    assert.equal(store.search('informação arquivada').length, 0)
  } finally {
    store.close()
  }
})

test('exclusão remove memória e relações', () => {
  const store = createStore()

  try {
    const first = store.create({
      title: 'Primeira',
      content: 'Primeiro conhecimento.',
      kind: 'semantic'
    })

    const second = store.create({
      title: 'Segunda',
      content: 'Segundo conhecimento.',
      kind: 'semantic'
    })

    store.link(first.id, second.id, 'related')
    store.delete(first.id)

    assert.equal(store.get(first.id), null)
    assert.equal(store.getLinks(second.id).length, 0)
    assert.equal(store.search('primeiro conhecimento').length, 0)
  } finally {
    store.close()
  }
})


import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('persiste memórias após fechar e reabrir o banco', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vivant-memory-'))
  const path = join(dir, 'memory.sqlite')

  try {
    const firstStore = new MemoryStore(path)
    const memory = firstStore.create({
      title: 'Memória persistente',
      content: 'Este conteúdo deve sobreviver ao fechamento do banco.',
      kind: 'semantic'
    })
    firstStore.close()

    const secondStore = new MemoryStore(path)
    try {
      assert.equal(secondStore.get(memory.id)?.content,
        'Este conteúdo deve sobreviver ao fechamento do banco.')
      assert.equal(secondStore.search('memória persistente').length, 1)
    } finally {
      secondStore.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('rejeita relações duplicadas', () => {
  const store = createStore()
  try {
    const a = store.create({
      title: 'Memória A',
      content: 'Conteúdo A.',
      kind: 'semantic'
    })
    const b = store.create({
      title: 'Memória B',
      content: 'Conteúdo B.',
      kind: 'semantic'
    })

    store.link(a.id, b.id, 'supports')
    assert.throws(() => store.link(a.id, b.id, 'supports'))
  } finally {
    store.close()
  }
})

test('rejeita relações com memórias inexistentes', () => {
  const store = createStore()
  try {
    const a = store.create({
      title: 'Memória existente',
      content: 'Conteúdo.',
      kind: 'semantic'
    })

    assert.throws(() => store.link(a.id, 'id-inexistente', 'related'))
  } finally {
    store.close()
  }
})

test('busca não quebra com pontuação e caracteres especiais', () => {
  const store = createStore()
  try {
    store.create({
      title: 'Linguagem C',
      content: 'Programação em C para sistemas.',
      kind: 'semantic'
    })

    assert.equal(store.search('C++ (linguagem)').length, 1)
    assert.deepEqual(store.search('!@#$%^&*()'), [])
  } finally {
    store.close()
  }
})
