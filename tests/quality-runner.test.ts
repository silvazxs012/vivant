import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runQualityBenchmark } from '../src/improvement/quality-runner.js'
import type { AIProvider } from '../src/providers/types.js'

test('quality runner captures all 140 raw responses without inventing a score', async () => {
  let calls = 0
  const provider: AIProvider = {
    name: 'mock-quality',
    model: 'mock-v1',
    async generate() {
      calls++
      return {
        text: `Resposta ${calls}`,
        provider: this.name,
        model: this.model,
        incomplete: calls === 2
      }
    }
  }
  const result = await runQualityBenchmark(provider)
  assert.equal(calls, 140)
  assert.equal(result.total, 140)
  assert.equal(result.completed, 139)
  assert.equal(result.incomplete, 1)
  assert.equal(result.failed, 0)
  assert.equal(result.score, null)
  assert.equal(result.evaluationStatus, 'awaiting-independent-semantic-review')
  assert.ok(result.results.every(item => item.answer))
})

test('quality runner preserves failed cases and continues the benchmark', async () => {
  let calls = 0
  const provider: AIProvider = {
    name: 'mock-failure',
    model: 'mock-v1',
    async generate() {
      calls++
      if (calls === 3) throw new Error('simulated provider error')
      return { text: 'Resposta válida', provider: this.name, model: this.model }
    }
  }
  const result = await runQualityBenchmark(provider)
  assert.equal(result.total, 140)
  assert.equal(result.failed, 1)
  assert.equal(result.results[2].caseId, 'reasoning-03')
  assert.match(result.results[2].error || '', /simulated provider error/)
  assert.equal(result.completed, 139)
})

test('quality runner stops after repeated failures and reports unrun cases', async () => {
  let calls = 0
  const provider: AIProvider = {
    name: 'mock-down',
    model: 'mock-v1',
    async generate() {
      calls++
      throw new Error('provider unavailable')
    }
  }
  const result = await runQualityBenchmark(provider, { maxConsecutiveFailures: 2 })
  assert.equal(calls, 2)
  assert.equal(result.failed, 2)
  assert.equal(result.total, 2)
  assert.equal(result.expectedTotal, 140)
  assert.equal(result.unrun, 138)
  assert.equal(result.stoppedEarly, true)
  assert.equal(result.stopReason, 'consecutive_failures')
})

test('quality runner stops cleanly when externally cancelled', async () => {
  const controller = new AbortController()
  let calls = 0
  const provider: AIProvider = {
    name: 'mock-abort',
    model: 'mock-v1',
    async generate() {
      calls++
      if (calls === 1) controller.abort()
      return { text: 'Resposta', provider: this.name, model: this.model }
    }
  }
  const result = await runQualityBenchmark(provider, { signal: controller.signal })
  assert.equal(result.aborted, true)
  assert.equal(result.total, 1)
  assert.equal(result.completed, 1)
})

test('quality runner validates provider and timeout', async () => {
  const provider: AIProvider = {
    name: 'mock',
    model: 'mock-v1',
    async generate() { return { text: 'ok', provider: 'mock', model: 'mock-v1' } }
  }
  await assert.rejects(runQualityBenchmark(provider, { timeoutMs: 999 }), /Timeout/)
  await assert.rejects(runQualityBenchmark(null as unknown as AIProvider), /Provedor/)
})
