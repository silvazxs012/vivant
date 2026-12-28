import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '../src/memory/store.js'
import { MemoryGraph, MEMORY_RELATIONS } from '../src/memory/graph.js'

function setup() {
  const store = new MemoryStore(':memory:')
  const graph = new MemoryGraph(store)

  const a = store.create({
    title: 'Memória A',
    content: 'Conceito inicial.',
    kind: 'semantic',
  })
  const b = store.create({
    title: 'Memória B',
    content: 'Conceito relacionado.',
    kind: 'semantic',
  })
  const c = store.create({
    title: 'Memória C',
    content: 'Conceito derivado.',
    kind: 'semantic',
  })

  return { store, graph, a, b, c }
}

test('catálogo possui relações tipadas e conhecidas', () => {
  assert.ok(MEMORY_RELATIONS.includes('related_to'))
  assert.ok(MEMORY_RELATIONS.includes('supports'))
  assert.ok(MEMORY_RELATIONS.includes('contradicts'))
  assert.ok(MEMORY_RELATIONS.includes('derived_from'))
  assert.ok(MEMORY_RELATIONS.length >= 8)
})

test('cria relação tipada entre duas memórias', () => {
  const { store, graph, a, b } = setup()
  try {
    const id = graph.connect(a.id, b.id, 'supports')
    assert.ok(id)
    const links = store.getLinks(a.id)
    assert.equal(links.length, 1)
    assert.equal(links[0].relation, 'supports')
    assert.equal(links[0].source_id, a.id)
    assert.equal(links[0].target_id, b.id)
  } finally {
    store.close()
  }
})

test('recusa relações fora do catálogo tipado', () => {
  const { store, graph, a, b } = setup()
  try {
    assert.throws(
      () => graph.connect(a.id, b.id, 'invented_relation' as never),
      /Unsupported memory relation/,
    )
  } finally {
    store.close()
  }
})

test('consulta vizinhos nos dois sentidos da relação', () => {
  const { store, graph, a, b, c } = setup()
  try {
    graph.connect(a.id, b.id, 'related_to')
    graph.connect(c.id, a.id, 'supports')
    const neighbors = graph.getNeighbors(a.id)
    const ids = neighbors.map(memory => memory.id)
    assert.equal(neighbors.length, 2)
    assert.ok(ids.includes(b.id))
    assert.ok(ids.includes(c.id))
  } finally {
    store.close()
  }
})

test('percorre grafo respeitando profundidade', () => {
  const { store, graph, a, b, c } = setup()
  try {
    graph.connect(a.id, b.id, 'related_to')
    graph.connect(b.id, c.id, 'derived_from')
    const firstLevel = graph.getNeighborhood(a.id, { depth: 1 })
    const secondLevel = graph.getNeighborhood(a.id, { depth: 2 })
    assert.equal(firstLevel?.nodes.length, 2)
    assert.equal(firstLevel?.edges.length, 1)
    assert.equal(secondLevel?.nodes.length, 3)
    assert.equal(secondLevel?.edges.length, 2)
  } finally {
    store.close()
  }
})

test('não duplica nós em ciclos do grafo', () => {
  const { store, graph, a, b, c } = setup()
  try {
    graph.connect(a.id, b.id, 'related_to')
    graph.connect(b.id, c.id, 'related_to')
    graph.connect(c.id, a.id, 'related_to')
    const result = graph.getNeighborhood(a.id, { depth: 5 })
    assert.equal(result?.nodes.length, 3)
    assert.equal(result?.edges.length, 3)
  } finally {
    store.close()
  }
})

test('limita nós e mantém somente arestas cujas pontas foram retornadas', () => {
  const { store, graph, a, b, c } = setup()
  try {
    graph.connect(a.id, b.id, 'related_to')
    graph.connect(a.id, c.id, 'related_to')
    const result = graph.getNeighborhood(a.id, {
      depth: 2,
      maxNodes: 2,
    })
    assert.equal(result?.nodes.length, 2)
    assert.equal(result?.edges.length, 1)

    const nodeIds = new Set(result?.nodes.map(node => node.id))
    for (const edge of result?.edges ?? []) {
      assert.ok(
        typeof edge.source_id === 'string' && nodeIds.has(edge.source_id),
        'A aresta deve apontar para um nó de origem retornado.',
      )
      assert.ok(
        typeof edge.target_id === 'string' && nodeIds.has(edge.target_id),
        'A aresta deve apontar para um nó de destino retornado.',
      )
    }
  } finally {
    store.close()
  }
})

test('retorna null para memória raiz inexistente', () => {
  const { store, graph } = setup()
  try {
    assert.equal(
      graph.getNeighborhood('00000000-0000-4000-8000-000000000000'),
      null,
    )
  } finally {
    store.close()
  }
})

test('valida limites de profundidade e quantidade', () => {
  const { store, graph, a } = setup()
  try {
    assert.throws(
      () => graph.getNeighborhood(a.id, { depth: 0 }),
      /Depth must be/,
    )
    assert.throws(
      () => graph.getNeighborhood(a.id, { depth: 6 }),
      /Depth must be/,
    )
    assert.throws(
      () => graph.getNeighborhood(a.id, { maxNodes: 0 }),
      /maxNodes must be/,
    )
    assert.throws(
      () => graph.getNeighborhood(a.id, { maxNodes: 501 }),
      /maxNodes must be/,
    )
  } finally {
    store.close()
  }
})
