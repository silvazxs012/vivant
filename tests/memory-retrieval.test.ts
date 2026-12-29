import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '../src/memory/store.js'
import { MemoryRetriever } from '../src/memory/retrieval.js'

function setup() {
  const store = new MemoryStore(':memory:')
  const retriever = new MemoryRetriever(store)
  return { store, retriever }
}

test('recupera memórias globais e dos escopos autorizados', () => {
  const { store, retriever } = setup()

  try {
    store.create({
      title: 'Projeto VIVANT global',
      content: 'Arquitetura compartilhada do projeto VIVANT.',
      kind: 'semantic',
    })

    store.create({
      title: 'Projeto VIVANT research',
      content: 'Pesquisa do projeto VIVANT pelo agente.',
      kind: 'semantic',
      scope: 'agent',
      scopeId: 'research',
    })

    store.create({
      title: 'Projeto VIVANT workspace',
      content: 'Decisão do projeto VIVANT nesta execução.',
      kind: 'episodic',
      scope: 'workspace',
      scopeId: 'workspace-123',
    })

    const result = retriever.retrieve('projeto VIVANT', {
      agentId: 'research',
      workspaceId: 'workspace-123',
    })

    assert.equal(result.memories.length, 3)
    assert.equal(result.totalFound, 3)
    assert.ok(result.context.includes('MEMÓRIAS RECUPERADAS'))
  } finally {
    store.close()
  }
})

test('não mistura memórias de outros agentes e workspaces', () => {
  const { store, retriever } = setup()

  try {
    store.create({
      title: 'Projeto VIVANT research',
      content: 'Pesquisa do projeto VIVANT.',
      kind: 'semantic',
      scope: 'agent',
      scopeId: 'research',
    })

    store.create({
      title: 'Projeto VIVANT programming',
      content: 'Programação do projeto VIVANT.',
      kind: 'semantic',
      scope: 'agent',
      scopeId: 'programming',
    })

    store.create({
      title: 'Projeto VIVANT workspace A',
      content: 'Decisão do projeto VIVANT.',
      kind: 'episodic',
      scope: 'workspace',
      scopeId: 'workspace-A',
    })

    store.create({
      title: 'Projeto VIVANT workspace B',
      content: 'Outra decisão do projeto VIVANT.',
      kind: 'episodic',
      scope: 'workspace',
      scopeId: 'workspace-B',
    })

    const result = retriever.retrieve('projeto VIVANT', {
      agentId: 'research',
      workspaceId: 'workspace-A',
    })

    assert.equal(result.memories.length, 2)

    for (const item of result.memories) {
      assert.ok(
        item.memory.scope === 'agent' &&
        item.memory.scope_id === 'research' ||
        item.memory.scope === 'workspace' &&
        item.memory.scope_id === 'workspace-A',
      )
    }
  } finally {
    store.close()
  }
})

test('ordena resultados considerando a confiança', () => {
  const { store, retriever } = setup()

  try {
    store.create({
      title: 'Projeto VIVANT baixa confiança',
      content: 'Informação do projeto VIVANT.',
      kind: 'semantic',
      confidence: 0.2,
    })

    store.create({
      title: 'Projeto VIVANT alta confiança',
      content: 'Informação do projeto VIVANT.',
      kind: 'semantic',
      confidence: 0.99,
    })

    const result = retriever.retrieve('projeto VIVANT')

    assert.equal(result.memories.length, 2)
    assert.equal(
      result.memories[0].memory.title,
      'Projeto VIVANT alta confiança',
    )
    assert.ok(result.memories[0].score > result.memories[1].score)
  } finally {
    store.close()
  }
})

test('respeita limite de resultados', () => {
  const { store, retriever } = setup()

  try {
    for (let index = 0; index < 5; index++) {
      store.create({
        title: `Projeto VIVANT ${index}`,
        content: `Informação do projeto VIVANT número ${index}.`,
        kind: 'semantic',
      })
    }

    const result = retriever.retrieve('projeto VIVANT', {
      limit: 2,
    })

    assert.equal(result.memories.length, 2)
    assert.equal(result.totalFound, 5)
    assert.equal(result.truncated, true)
  } finally {
    store.close()
  }
})

test('limita o tamanho do contexto recuperado', () => {
  const { store, retriever } = setup()

  try {
    store.create({
      title: 'Projeto VIVANT extenso',
      content: 'projeto vivant '.repeat(1000),
      kind: 'semantic',
    })

    const result = retriever.retrieve('projeto vivant', {
      maxContextChars: 500,
    })

    assert.ok(result.context.length <= 500)
    assert.equal(result.truncated, true)
  } finally {
    store.close()
  }
})

test('permite filtrar por categoria de memória', () => {
  const { store, retriever } = setup()

  try {
    store.create({
      title: 'Projeto VIVANT semântico',
      content: 'Conhecimento do projeto VIVANT.',
      kind: 'semantic',
    })

    store.create({
      title: 'Projeto VIVANT episódico',
      content: 'Evento do projeto VIVANT.',
      kind: 'episodic',
    })

    const result = retriever.retrieve('projeto VIVANT', {
      kind: 'episodic',
    })

    assert.equal(result.memories.length, 1)
    assert.equal(result.memories[0].memory.kind, 'episodic')
  } finally {
    store.close()
  }
})

test('consulta vazia não recupera memórias', () => {
  const { store, retriever } = setup()

  try {
    const result = retriever.retrieve('   ')

    assert.equal(result.memories.length, 0)
    assert.equal(result.context, '')
    assert.equal(result.totalFound, 0)
  } finally {
    store.close()
  }
})

test('rejeita identificadores de escopo inválidos', () => {
  const { store, retriever } = setup()

  try {
    assert.throws(
      () => retriever.retrieve('projeto vivant', {
        agentId: '../outro-agente',
      }),
      /ID do agente inválido/,
    )

    assert.throws(
      () => retriever.retrieve('projeto vivant', {
        workspaceId: '../outro-workspace',
      }),
      /ID do workspace inválido/,
    )
  } finally {
    store.close()
  }
})

test('rejeita limites inválidos', () => {
  const { store, retriever } = setup()

  try {
    assert.throws(
      () => retriever.retrieve('projeto vivant', { limit: 0 }),
      /Limite de memórias/,
    )

    assert.throws(
      () => retriever.retrieve('projeto vivant', {
        maxContextChars: 100,
      }),
      /Limite de contexto/,
    )
  } finally {
    store.close()
  }
})


test('recupera memória relevante mesmo quando a consulta contém contexto adicional', () => {
  const { store, retriever } = setup()
  try {
    store.create({
      title: 'Preferência de respostas diretas em português',
      content: 'Responder em português com clareza e sem rodeios.',
      kind: 'semantic',
      confidence: 0.95
    })

    const result = retriever.retrieve(
      'Pode me ajudar a planejar meus estudos para a próxima semana, considerando minha preferência por respostas diretas em português e explicações claras?'
    )

    assert.ok(result.memories.some(item =>
      item.memory.title.includes('respostas diretas')
    ))
  } finally {
    store.close()
  }
})

test('consulta composta ignora palavras funcionais e não exige todos os termos na memória', () => {
  const { store, retriever } = setup()
  try {
    store.create({
      title: 'Projeto de programação TypeScript',
      content: 'A aplicação utiliza TypeScript e SQLite.',
      kind: 'semantic'
    })

    const result = retriever.retrieve(
      'Você pode me explicar como evoluir a arquitetura de programação TypeScript e quais são as melhores práticas para esse projeto?'
    )

    assert.ok(result.memories.some(item =>
      item.memory.title === 'Projeto de programação TypeScript'
    ))
  } finally {
    store.close()
  }
})

test('consulta formada somente por palavras funcionais não dispara recuperação ampla', () => {
  const { store, retriever } = setup()
  try {
    store.create({
      title: 'Projeto VIVANT',
      content: 'Arquitetura do assistente.',
      kind: 'semantic'
    })

    const result = retriever.retrieve('como fazer isso para você e para mim')
    assert.equal(result.totalFound, 0)
    assert.equal(result.memories.length, 0)
  } finally {
    store.close()
  }
})
