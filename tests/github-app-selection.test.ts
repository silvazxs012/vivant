import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isValidRepositorySelection } from '../src/github/app.js'

test('accepts unique positive repository IDs and an empty selection', () => {
  assert.equal(isValidRepositorySelection([1, 2, 99]), true)
  assert.equal(isValidRepositorySelection([]), true)
})

test('rejects duplicate, non-positive, non-integer and oversized selections', () => {
  assert.equal(isValidRepositorySelection([1, 1]), false)
  assert.equal(isValidRepositorySelection([0]), false)
  assert.equal(isValidRepositorySelection([-1]), false)
  assert.equal(isValidRepositorySelection([1.5]), false)
  assert.equal(isValidRepositorySelection('1,2'), false)
  assert.equal(isValidRepositorySelection(Array.from({ length: 101 }, (_, i) => i + 1)), false)
})
