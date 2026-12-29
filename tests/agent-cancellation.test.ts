import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeAgent } from '../src/agents/execute.js'
import type { AIProvider, GenerateResult } from '../src/providers/types.js'

test('propagates AbortSignal to the active provider request', async () => {
  const controller = new AbortController()
  let started = false
  const provider: AIProvider = {
    name: 'cancellation-test',
    model: 'cancellation-test-model',
    async generate(options) {
      started = true
      return await new Promise<GenerateResult>((_, reject) => {
        if (options.signal?.aborted) {
          reject(new Error('provider aborted'))
          return
        }
        options.signal?.addEventListener('abort', () => reject(new Error('provider aborted')), { once: true })
      })
    }
  }

  const execution = executeAgent({
    provider,
    message: 'Responda ao teste.',
    signal: controller.signal
  }, 'reasoning', 'Raciocínio', 'Você é um agente de teste.')

  for (let attempt = 0; attempt < 20 && !started; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  assert.equal(started, true)
  controller.abort()
  await assert.rejects(execution, /provider aborted/)
})
