import { test } from 'node:test'
import assert from 'node:assert/strict'
import { benchmarkTeam } from '../src/improvement/benchmark-team.js'
import { runOrchestration } from '../src/orchestrator/index.js'
import type { AIProvider } from '../src/providers/types.js'

function fixture() {
  let count = 0
  const provider: AIProvider = {
    name: 'groq', model: 'fixture',
    async generate(options) {
      count++
      assert.equal(options.cacheable, false)
      return { provider: 'groq', model: 'fixture', text: 'Resultado de teste controlado.' }
    }
  }
  return { provider, count: () => count }
}

test('team benchmark records real graph execution with simulated inference', async () => {
  const f = fixture()
  const run = benchmarkTeam([f.provider], 50)
  const result = await run.team.generate({ message: 'Explique como implementar um algoritmo em Python e revise o código.' })
  assert.ok(result.text)
  assert.ok(run.traces[0].agents.length > 0)
  assert.equal(run.traces[0].attempts.length, f.count())
  assert.ok(f.count() > 0)
})

test('invocation ceiling is shared by concurrent cases and retries', async () => {
  const f = fixture()
  const run = benchmarkTeam([f.provider], 1)
  await Promise.allSettled(['Calcule 5 + 7', 'Explique a gravidade'].map(message => run.team.generate({ message })))
  assert.equal(f.count(), 1)
  assert.equal(run.calls, 1)
})

test('invalid budgets, duplicate providers and pre-cancelled runs cannot dispatch', async () => {
  const f = fixture()
  assert.throws(() => benchmarkTeam([f.provider], Infinity))
  assert.throws(() => benchmarkTeam([f.provider, f.provider], 10))
  const run = benchmarkTeam([f.provider], 5)
  await assert.rejects(run.team.generate({ message: 'oi', signal: AbortSignal.abort() }))
  await assert.rejects(runOrchestration(f.provider, 'oi', undefined, undefined, undefined,
    'private', undefined, undefined, 'benchmark'), /memória/)
  assert.equal(f.count(), 0)
})
