import test from 'node:test'
import assert from 'node:assert/strict'
import { GenerationCache } from '../src/intelligence/generation-cache.js'

const result = {
  text: 'Resposta determinística',
  provider: 'groq',
  model: 'test-model'
}

test('cache reutiliza somente resultados explicitamente elegíveis', () => {
  const cache = new GenerationCache(30000, 10, () => 1000)
  const options = { message: 'Explique a diferença entre A e B', cacheable: true as const }

  assert.equal(cache.get('groq', 'test-model', options), null)
  cache.set('groq', 'test-model', options, result)
  assert.deepEqual(cache.get('groq', 'test-model', options), result)
  assert.equal(cache.get('gemini', 'test-model', options), null)
  assert.equal(cache.get('groq', 'test-model', { ...options, cacheable: false }), null)
})

test('cache expira e não armazena respostas incompletas', () => {
  let now = 1000
  const cache = new GenerationCache(5000, 10, () => now)
  const options = { message: 'Tarefa', cacheable: true as const }

  cache.set('groq', 'model', options, result)
  assert.equal(cache.get('groq', 'model', options)?.text, result.text)

  now = 6000
  assert.equal(cache.get('groq', 'model', options), null)

  cache.set('groq', 'model', options, { ...result, incomplete: true })
  assert.equal(cache.size, 0)
})

test('cache aplica limite LRU e limpa entradas', () => {
  const cache = new GenerationCache(30000, 2, () => 1000)
  const options = (message: string) => ({ message, cacheable: true as const })

  cache.set('groq', 'model', options('A'), result)
  cache.set('groq', 'model', options('B'), result)
  assert.equal(cache.get('groq', 'model', options('A'))?.text, result.text)
  cache.set('groq', 'model', options('C'), result)

  assert.equal(cache.get('groq', 'model', options('A'))?.text, result.text)
  assert.equal(cache.get('groq', 'model', options('B')), null)
  assert.equal(cache.size, 2)

  cache.clear()
  assert.equal(cache.size, 0)
})
