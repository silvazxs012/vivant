import test from 'node:test'
import assert from 'node:assert/strict'
import { ProviderHealthRegistry } from '../src/providers/health.js'

test('circuit breaker abre após falhas consecutivas e recupera após cooldown', () => {
  let now = 1000
  const health = new ProviderHealthRegistry(2, 5000, () => now)

  health.recordFailure('groq')
  assert.equal(health.isAvailable('groq'), true)

  health.recordFailure('groq')
  assert.equal(health.isAvailable('groq'), false)
  assert.equal(health.snapshot()[0].openUntil, 6000)

  now = 6000
  assert.equal(health.isAvailable('groq'), true)
})

test('roteamento evita provedores em cooldown e mantém fallback saudável', () => {
  let now = 1000
  const health = new ProviderHealthRegistry(1, 5000, () => now)
  health.recordFailure('groq')

  const ordered = health.order([{ name: 'groq' }, { name: 'gemini' }])
  assert.deepEqual(ordered.map(item => item.name), ['gemini'])

  health.recordFailure('gemini')
  assert.deepEqual(
    health.order([{ name: 'groq' }, { name: 'gemini' }]).map(item => item.name),
    ['groq']
  )

  now = 7000
  assert.deepEqual(
    health.order([{ name: 'groq' }, { name: 'gemini' }]).map(item => item.name),
    ['groq', 'gemini']
  )
})

test('sucesso fecha circuito e limpa histórico de falhas', () => {
  const health = new ProviderHealthRegistry(1, 5000, () => 1000)
  health.recordFailure('openrouter')
  health.recordSuccess('openrouter')

  assert.equal(health.isAvailable('openrouter'), true)
  assert.deepEqual(health.snapshot(), [])
})

test('identificadores inválidos são rejeitados', () => {
  const health = new ProviderHealthRegistry()
  assert.throws(() => health.recordFailure('../invalid'), /Identificador/)
})
