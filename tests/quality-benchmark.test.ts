import test from 'node:test'
import assert from 'node:assert/strict'
import { QUALITY_BENCHMARKS, getQualityBenchmarkCoverage } from '../src/improvement/quality-benchmark.js'

test('benchmark semântico contém 140 tarefas únicas em sete dimensões', () => {
  const coverage = getQualityBenchmarkCoverage()
  assert.equal(coverage.total, 140)
  assert.equal(Object.keys(coverage.dimensions).length, 7)
  for (const [dimension, count] of Object.entries(coverage.dimensions)) {
    assert.equal(count, 20, `Dimensão ${dimension} deve ter 20 tarefas`)
  }
  assert.equal(new Set(QUALITY_BENCHMARKS.map(item => item.id)).size, 140)
  assert.ok(QUALITY_BENCHMARKS.every(item => item.prompt.trim().length >= 30))
})

test('benchmark inclui casos adversariais distribuídos em todas as dimensões', () => {
  const adversarial = QUALITY_BENCHMARKS.filter(item => item.difficulty === 'adversarial')
  assert.equal(adversarial.length, 35)
  for (const dimension of Object.keys(getQualityBenchmarkCoverage().dimensions)) {
    assert.equal(adversarial.filter(item => item.dimension === dimension).length, 5)
  }
})

test('dataset permanece congelado para comparação reproduzível', () => {
  assert.ok(Object.isFrozen(QUALITY_BENCHMARKS))
  assert.ok(QUALITY_BENCHMARKS.every(item => Object.isFrozen(item)))
})
