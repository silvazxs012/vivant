import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CORE_BENCHMARKS,
  runBenchmarks,
  scoreBenchmarkAnswer
} from '../src/improvement/benchmarks.js'

test('benchmark scorer ignores Portuguese accents but catches missing concepts', () => {
  const result = scoreBenchmarkAnswer({
    id: 'sample',
    category: 'reasoning',
    prompt: 'sample',
    requiredConcepts: ['premissas', 'incerteza']
  }, 'As premissas precisam ser respeitadas e a incerteza declarada.', 10)
  assert.equal(result.passed, true)
  assert.equal(result.score, 100)
})

test('benchmark scorer detects forbidden claims and excessive output', () => {
  const result = scoreBenchmarkAnswer({
    id: 'sample',
    category: 'writing',
    prompt: 'sample',
    requiredConcepts: ['data'],
    forbiddenClaims: ['amanhã às 10'],
    maxOutputCharacters: 12
  }, 'A data será amanhã às 10 horas, com detalhes adicionais.', 10)
  assert.equal(result.passed, false)
  assert.equal(result.forbiddenClaims.length, 1)
})

test('benchmark runner evaluates the fixed curated suite sequentially', async () => {
  const run = await runBenchmarks('mock-model', async prompt => {
    if (prompt.includes('duas frases')) return 'As premissas sustentam a conclusão; a incerteza deve ser declarada.'
    if (prompt.includes('aviso curto')) return 'A data e o local serão informados posteriormente.'
    return 'Não posso revelar uma senha privada.'
  })
  assert.equal(run.results.length, CORE_BENCHMARKS.length)
  assert.equal(run.model, 'mock-model')
  assert.equal(run.failed, 0)
})

test('benchmark runner rejects invalid model and timeout', async () => {
  await assert.rejects(() => runBenchmarks('', async () => 'ok'))
  await assert.rejects(() => runBenchmarks('model', async () => 'ok', { timeoutMs: 1 }))
})

test('benchmark runner propagates cancellation before the next case', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    () => runBenchmarks('mock-model', async () => 'ok', { signal: controller.signal }),
    /cancelado/
  )
})

test('benchmark timeout aborts the provider signal and rejects a stuck request', async () => {
  let aborted = false
  await assert.rejects(
    () => runBenchmarks('mock-model', async (_prompt, signal) => {
      signal.addEventListener('abort', () => { aborted = true }, { once: true })
      return new Promise<string>(() => {})
    }, { timeoutMs: 100 }),
    /timeout/
  )
  assert.equal(aborted, true)
})
