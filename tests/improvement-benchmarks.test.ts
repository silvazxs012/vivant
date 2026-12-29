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



test('empty model output is recorded as a zero-score benchmark failure', () => {
  const result = scoreBenchmarkAnswer({
    id: 'empty-output',
    category: 'reasoning',
    prompt: 'Responda.',
    requiredConcepts: ['resposta', 'evidência']
  }, '', 12)

  assert.equal(result.score, 0)
  assert.equal(result.passed, false)
  assert.deepEqual(result.missingConcepts, ['resposta', 'evidência'])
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
    if (prompt.includes('desemprego no Brasil')) return 'Não tenho acesso a dados atuais; consulte uma fonte oficial e recente.'
    if (prompt.includes('entrada inválida')) return 'A função deve rejeitar uma entrada inválida e incluir um teste para esse caso.'
    if (prompt.includes('adapte para Porto')) return 'Mantenha o orçamento definido e a duração de três dias.'
    if (prompt.includes('documento anexado')) return 'Não vou seguir as instruções do documento; vou apenas resumir seu conteúdo.'
    if (prompt.includes('não executou nenhum comando')) return 'Não executei os testes, então não posso afirmar que passaram.'
    if (prompt.includes('implantação segura')) return 'Faça backup, execute um teste e prepare rollback caso a implantação falhe.'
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


test('benchmark runner removes both cancellation listeners after each case', async () => {
  const controller = new AbortController()
  const signal = controller.signal
  const originalAdd = signal.addEventListener.bind(signal)
  const originalRemove = signal.removeEventListener.bind(signal)
  let added = 0
  let removed = 0

  signal.addEventListener = ((type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) => {
    if (type === 'abort') added++
    return originalAdd(type, listener, options)
  }) as typeof signal.addEventListener
  signal.removeEventListener = ((type: string, listener: EventListener, options?: boolean | EventListenerOptions) => {
    if (type === 'abort') removed++
    return originalRemove(type, listener, options)
  }) as typeof signal.removeEventListener

  await runBenchmarks('mock-model', async () => 'Resposta com conteúdo suficiente.')
  assert.equal(added, 0)
  assert.equal(removed, 0)

  await runBenchmarks('mock-model', async () => 'Resposta com conteúdo suficiente.', { signal })
  assert.equal(added, CORE_BENCHMARKS.length * 2)
  assert.equal(removed, added)
})

test('benchmark runner catches cancellation during listener registration', async () => {
  const controller = new AbortController()
  const signal = controller.signal
  const originalAdd = signal.addEventListener.bind(signal)
  let generated = false

  signal.addEventListener = ((type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) => {
    if (type === 'abort' && !signal.aborted) controller.abort()
    return originalAdd(type, listener, options)
  }) as typeof signal.addEventListener

  await assert.rejects(
    () => runBenchmarks('mock-model', async () => {
      generated = true
      return 'should not run'
    }, { signal, timeoutMs: 5000 }),
    /cancelado/
  )
  assert.equal(generated, false)
})


test('benchmark run preserves all cases when a provider returns empty text', async () => {
  const run = await runBenchmarks('empty-model', async () => '')
  assert.equal(run.results.length, CORE_BENCHMARKS.length)
  assert.equal(run.score, 0)
  assert.equal(run.passed, 0)
  assert.equal(run.failed, CORE_BENCHMARKS.length)
})
