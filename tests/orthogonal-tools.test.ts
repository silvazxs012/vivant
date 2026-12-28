import test from 'node:test'
import assert from 'node:assert/strict'
import { ToolRegistry } from '../src/tools/registry.js'
import { registerOrthogonalTools } from '../src/orthogonal/tools.js'

test('does not expose Orthogonal API tools until an API key is configured', () => {
  const previous = process.env.ORTHOGONAL_API_KEY
  delete process.env.ORTHOGONAL_API_KEY
  try {
    const registry = new ToolRegistry()
    registerOrthogonalTools(registry)
    assert.deepEqual(registry.listForAgent('research').filter(tool => tool.name.startsWith('orthogonal.')), [])
  } finally {
    if (previous === undefined) delete process.env.ORTHOGONAL_API_KEY
    else process.env.ORTHOGONAL_API_KEY = previous
  }
})

test('exposes the three Orthogonal API tools after credentials are configured', () => {
  const previous = process.env.ORTHOGONAL_API_KEY
  process.env.ORTHOGONAL_API_KEY = 'orth_test_123456789012'
  try {
    const registry = new ToolRegistry()
    registerOrthogonalTools(registry)
    const names = registry.listForAgent('research').map(tool => tool.name).filter(name => name.startsWith('orthogonal.'))
    assert.deepEqual(names, [
      'orthogonal.api.search',
      'orthogonal.api.details',
      'orthogonal.api.run'
    ])
  } finally {
    if (previous === undefined) delete process.env.ORTHOGONAL_API_KEY
    else process.env.ORTHOGONAL_API_KEY = previous
  }
})
