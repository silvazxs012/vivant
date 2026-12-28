import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '../src/memory/store.js'
import { consolidateConversationMemory } from '../src/memory/consolidation.js'
import { app } from '../src/app.js'

test('atualiza conteúdo e mantém o índice FTS sincronizado', () => {
  const store = new MemoryStore(':memory:')
  try {
    const original = store.create({
      title: 'Preferência de resposta',
      content: 'Prefiro respostas curtas e diretas.',
      kind: 'semantic',
      tags: ['preference']
    })
    const updated = store.update(original.id, {
      content: 'Prefiro respostas detalhadas e completas.'
    })
    assert.equal(updated.content, 'Prefiro respostas detalhadas e completas.')
    assert.equal(store.search('detalhadas completas', { scope: 'global' }).length, 1)
    assert.equal(store.search('curtas diretas', { scope: 'global' }).length, 0)
    assert.equal(store.verifyIntegrity().ok, true)
  } finally {
    store.close()
  }
})

test('lista memórias com filtros e limites validados', () => {
  const store = new MemoryStore(':memory:')
  try {
    store.create({ title: 'A', content: 'Conteúdo A', kind: 'semantic' })
    store.create({ title: 'B', content: 'Conteúdo B', kind: 'procedural' })
    assert.equal(store.list({ kind: 'semantic' }).length, 1)
    assert.throws(() => store.list({ limit: 201 }))
  } finally {
    store.close()
  }
})

test('atualiza automaticamente somente quando a mudança é explícita e inequívoca', () => {
  const store = new MemoryStore(':memory:')
  try {
    const first = consolidateConversationMemory(store, 'Prefiro respostas curtas e diretas.')
    assert.equal(first.saved, true)
    const changed = consolidateConversationMemory(
      store,
      'Na verdade, prefiro respostas longas e diretas.'
    )
    assert.equal('updated' in changed, true)
    if (!('memoryId' in changed)) return
    assert.equal(store.list({ scope: 'global', status: 'active' }).length, 1)
    assert.equal(store.get(changed.memoryId)?.content,
      'Na verdade, prefiro respostas longas e diretas.')
  } finally {
    store.close()
  }
})

test('encaminha possível contradição para revisão sem sobrescrever memória', () => {
  const store = new MemoryStore(':memory:')
  try {
    const first = consolidateConversationMemory(store, 'Prefiro respostas curtas e diretas.')
    assert.equal(first.saved, true)
    const candidate = consolidateConversationMemory(store, 'Prefiro respostas detalhadas e completas.')
    assert.equal('reviewRequired' in candidate, true)
    assert.equal(store.list({ scope: 'global', status: 'active' }).length, 1)
    assert.equal(store.listReviews('pending').length, 1)
    assert.equal(store.list({ scope: 'global' })[0].content,
      'Prefiro respostas curtas e diretas.')
  } finally {
    store.close()
  }
})

test('não cria revisões pendentes duplicadas para a mesma declaração', () => {
  const store = new MemoryStore(':memory:')
  try {
    consolidateConversationMemory(store, 'Prefiro respostas curtas e diretas.')
    const first = consolidateConversationMemory(
      store,
      'Prefiro respostas detalhadas e completas.'
    )
    const second = consolidateConversationMemory(
      store,
      'Prefiro respostas detalhadas e completas.'
    )
    assert.equal('reviewRequired' in first, true)
    assert.equal('reviewRequired' in second, true)
    assert.equal(store.listReviews('pending').length, 1)
    if ('reviewId' in first && 'reviewId' in second) {
      assert.equal(first.reviewId, second.reviewId)
    }
  } finally {
    store.close()
  }
})

test('aceitar revisão substitui a memória relacionada atomicamente e rejeitar não altera dados', () => {
  const store = new MemoryStore(':memory:')
  try {
    const first = store.create({
      title: 'Preferência',
      content: 'Prefiro respostas curtas e diretas.',
      kind: 'semantic',
      tags: ['automatic', 'preference']
    })
    const reviewId = store.createReview({
      title: 'Nova preferência',
      content: 'Prefiro respostas detalhadas e completas.',
      kind: 'semantic',
      tags: ['automatic', 'preference'],
      conflictingMemoryId: first.id,
      reason: 'Teste de substituição'
    })
    const accepted = store.resolveReview(reviewId, 'accept')
    assert.equal(accepted?.id, first.id)
    assert.equal(store.get(first.id)?.content, 'Prefiro respostas detalhadas e completas.')
    assert.equal(store.listReviews('pending').length, 0)
    assert.equal(store.verifyIntegrity().ok, true)

    const rejectId = store.createReview({
      title: 'Não aplicar',
      content: 'Conteúdo alternativo para revisão.',
      kind: 'semantic',
      tags: ['automatic'],
      conflictingMemoryId: first.id,
      reason: 'Teste de rejeição'
    })
    store.resolveReview(rejectId, 'reject')
    assert.equal(store.get(first.id)?.content, 'Prefiro respostas detalhadas e completas.')
    assert.equal(store.listReviews('rejected').length, 1)
  } finally {
    store.close()
  }
})

test('não aplica revisão criada sobre uma versão antiga da memória', () => {
  const store = new MemoryStore(':memory:')
  try {
    const original = store.create({
      title: 'Preferência',
      content: 'Prefiro respostas curtas e diretas.',
      kind: 'semantic',
      tags: ['automatic', 'preference']
    })
    const reviewId = store.createReview({
      title: 'Atualização pendente',
      content: 'Prefiro respostas longas e diretas.',
      kind: 'semantic',
      tags: ['automatic', 'preference'],
      conflictingMemoryId: original.id,
      conflictingMemoryUpdatedAt: original.updated_at,
      reason: 'Revisão baseada em versão anterior'
    })
    store.update(original.id, { content: 'Prefiro respostas curtas e objetivas.' })
    assert.throws(
      () => store.resolveReview(reviewId, 'accept'),
      /alterada desde a criação/
    )
    assert.equal(store.get(original.id)?.content, 'Prefiro respostas curtas e objetivas.')
    assert.equal(store.listReviews('pending').length, 1)
  } finally {
    store.close()
  }
})

test('não aceita duas resoluções da mesma revisão', () => {
  const store = new MemoryStore(':memory:')
  try {
    const id = store.createReview({
      title: 'Teste',
      content: 'Conteúdo de revisão válido.',
      kind: 'semantic',
      tags: ['automatic'],
      conflictingMemoryId: null,
      reason: 'Teste'
    })
    store.resolveReview(id, 'reject')
    assert.throws(() => store.resolveReview(id, 'accept'))
  } finally {
    store.close()
  }
})

test('endpoints de gestão exigem chave forte e rejeitam credenciais inválidas', async () => {
  const previous = process.env.VIVANT_API_KEY
  try {
    delete process.env.VIVANT_API_KEY
    const disabled = await app.request('/api/memories')
    assert.equal(disabled.status, 503)

    process.env.VIVANT_API_KEY = 'x'.repeat(32)
    const unauthorized = await app.request('/api/memories', {
      headers: { Authorization: 'Bearer chave-incorreta' }
    })
    assert.equal(unauthorized.status, 401)

    const authorized = await app.request('/api/memories', {
      headers: { Authorization: 'Bearer ' + process.env.VIVANT_API_KEY }
    })
    assert.equal(authorized.status, 200)
  } finally {
    if (previous === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previous
  }
})


test('acesso local do navegador dispensa chave, mas origem externa não', async () => {
  const previousKey = process.env.VIVANT_API_KEY
  const previousHost = process.env.HOST
  process.env.HOST = '127.0.0.1'
  process.env.VIVANT_API_KEY = 'z'.repeat(40)
  try {
    const local = await app.request('http://localhost/api/skills', {
      headers: { 'sec-fetch-site': 'same-origin' }
    })
    assert.equal(local.status, 200)

    const external = await app.request('http://example.com/api/skills', {
      headers: { 'sec-fetch-site': 'same-origin' }
    })
    assert.equal(external.status, 401)
  } finally {
    if (previousKey === undefined) delete process.env.VIVANT_API_KEY
    else process.env.VIVANT_API_KEY = previousKey
    if (previousHost === undefined) delete process.env.HOST
    else process.env.HOST = previousHost
  }
})
