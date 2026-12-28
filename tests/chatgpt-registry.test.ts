import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProvidersFromEnv, getProviderStatus } from '../src/providers/registry.js'
import { isChatGPTUnlocked } from '../src/providers/chatgpt.js'

test('ChatGPT is not exposed while local credentials remain locked', () => {
  assert.equal(isChatGPTUnlocked(), false)
  const providers = createProvidersFromEnv({
    CHATGPT_ENABLED: 'true',
    VIVANT_PROVIDER: 'chatgpt'
  })
  assert.equal(providers.some(provider => provider.name === 'chatgpt'), false)
})

test('provider status advertises the supported ChatGPT connector', () => {
  const status = getProviderStatus({})
  assert.equal(status.supported.includes('chatgpt'), true)
})
