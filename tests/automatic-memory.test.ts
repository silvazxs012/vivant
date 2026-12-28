import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '../src/memory/store.js'
import { consolidateConversationMemory } from '../src/memory/consolidation.js'

test('salva preferências explicitamente duradouras', () => {
  const store = new MemoryStore(':memory:')
  try {
    const result = consolidateConversationMemory(
      store,
      'Prefiro respostas curtas e diretas.'
    )

    assert.equal(result.saved, true)
    if (!result.saved) return

    const saved = store.get(result.memoryId)
    assert.equal(saved?.content, 'Prefiro respostas curtas e diretas.')
    assert.equal(saved?.kind, 'semantic')
    assert.equal(saved?.scope, 'global')
    assert.equal(saved?.source_type, 'explicit_conversation')
    assert.equal(saved?.confidence, 0.95)
  } finally {
    store.close()
  }
})

test('salva instruções permanentes em português com acentos', () => {
  const store = new MemoryStore(':memory:')
  try {
    const result = consolidateConversationMemory(
      store,
      'Daqui pra frente, responda em português brasileiro.'
    )

    assert.equal(result.saved, true)
    if (!result.saved) return
    assert.equal(store.get(result.memoryId)?.kind, 'procedural')
  } finally {
    store.close()
  }
})

test('reconhece o pedido explícito de lembrar e normaliza hífen', () => {
  const store = new MemoryStore(':memory:')
  try {
    const result = consolidateConversationMemory(
      store,
      'Lembre-se de que meu projeto principal é a VIVANT.'
    )

    assert.equal(result.saved, true)
  } finally {
    store.close()
  }
})

test('não grava conversa comum sem sinal explícito de permanência', () => {
  const store = new MemoryStore(':memory:')
  try {
    const result = consolidateConversationMemory(
      store,
      'Hoje testei uma ideia e funcionou muito bem.'
    )

    assert.deepEqual(result, { saved: false, reason: 'not_explicit' })
    assert.equal(store.search('testei ideia').length, 0)
  } finally {
    store.close()
  }
})

test('bloqueia credenciais e dados pessoais sensíveis', () => {
  const store = new MemoryStore(':memory:')
  try {
    const password = consolidateConversationMemory(
      store,
      'Lembre que minha senha é exemplo-super-secreto.'
    )
    const health = consolidateConversationMemory(
      store,
      'Prefiro que você considere meu diagnóstico médico.'
    )

    assert.deepEqual(password, { saved: false, reason: 'sensitive_or_secret' })
    assert.deepEqual(health, { saved: false, reason: 'sensitive_or_secret' })
    assert.equal(store.search('exemplo super secreto').length, 0)
  } finally {
    store.close()
  }
})

test('não duplica memória já salva', () => {
  const store = new MemoryStore(':memory:')
  try {
    const first = consolidateConversationMemory(
      store,
      'Prefiro respostas curtas e diretas.'
    )
    const second = consolidateConversationMemory(
      store,
      'Prefiro respostas curtas e diretas.'
    )

    assert.equal(first.saved, true)
    assert.deepEqual(second, { saved: false, reason: 'duplicate' })
    assert.equal(store.search('respostas curtas diretas').length, 1)
  } finally {
    store.close()
  }
})

test('rejeita candidatos excessivamente longos', () => {
  const store = new MemoryStore(':memory:')
  try {
    const result = consolidateConversationMemory(
      store,
      'Prefiro ' + 'respostas '.repeat(100)
    )

    assert.deepEqual(result, { saved: false, reason: 'not_explicit' })
  } finally {
    store.close()
  }
})
