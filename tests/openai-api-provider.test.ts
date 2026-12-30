import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OpenAIResponsesProvider } from '../src/providers/openai-api.js'
import { createProvidersFromEnv, getProviderStatus } from '../src/providers/registry.js'

test('OpenAI Responses provider sends explicit instructions and extracts output text', async () => {
  const provider = new OpenAIResponsesProvider('sk-test-key-long-enough-for-validation', 'gpt-6.3-astra', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer sk-test-key-long-enough-for-validation')
    const body = JSON.parse(String(init?.body))
    assert.equal(body.model, 'gpt-6.3-astra')
    assert.equal(body.instructions, 'You are VIVANT')
    assert.equal(body.input, 'Olá')
    assert.deepEqual(body.reasoning, { effort: 'high' })
    assert.equal(body.store, false)
    assert.equal('temperature' in body, false)
    return new Response(JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'Resposta OpenAI' }] }]
    }), { status: 200 })
  })
  const result = await provider.generate({
    system: 'You are VIVANT', message: 'Olá', reasoningEffort: 'high', temperature: 0.2
  })
  assert.equal(result.text, 'Resposta OpenAI')
  assert.equal(result.provider, 'openai-api')
  assert.equal(result.incomplete, false)
})

test('OpenAI Responses provider supports JSON mode and preserves incomplete state', async () => {
  const provider = new OpenAIResponsesProvider('sk-test-key-long-enough-for-validation', 'gpt-4.1-mini', async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    assert.deepEqual(body.text, { format: { type: 'json_object' } })
    assert.equal('temperature' in body, false)
    return new Response(JSON.stringify({
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output_text: '{"ok":'
    }), { status: 200 })
  })
  const result = await provider.generate({ message: 'Return JSON', responseFormat: 'json' })
  assert.equal(result.incomplete, true)
  assert.equal(result.finishReason, 'max_output_tokens')
})

test('OpenAI Responses provider preserves refusal messages', async () => {
  const provider = new OpenAIResponsesProvider('sk-test-key-long-enough-for-validation', 'gpt-4.1-mini', async () =>
    new Response(JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'Não posso ajudar com esse pedido.' }] }]
    }), { status: 200 })
  )
  const result = await provider.generate({ message: 'Pedido não permitido' })
  assert.equal(result.text, 'Não posso ajudar com esse pedido.')
})

test('OpenAI Responses provider reports HTTP errors without exposing credentials', async () => {
  const provider = new OpenAIResponsesProvider('sk-test-key-long-enough-for-validation', 'gpt-4.1-mini', async (_url, init) => {
    assert.equal(String(init?.body).includes('sk-test-key'), false)
    return new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 })
  })
  await assert.rejects(provider.generate({ message: 'Olá' }), /quota exceeded/)
})

test('OpenAI text provider requires two explicit opt-ins and a model', () => {
  const base = { OPENAI_API_KEY: 'sk-test-key-long-enough-for-validation', OPENAI_TEXT_MODEL: 'gpt-6.3-astra' }
  assert.equal(createProvidersFromEnv(base).some(item => item.name === 'openai-api'), false)
  assert.equal(createProvidersFromEnv({ ...base, OPENAI_TEXT_ENABLED: 'true' }).some(item => item.name === 'openai-api'), false)
  const enabled = createProvidersFromEnv({
    ...base, OPENAI_TEXT_ENABLED: 'true', OPENAI_TEXT_BILLING_CONFIRMED: 'true'
  })
  assert.ok(enabled.some(item => item.name === 'openai-api'))
  assert.ok(getProviderStatus({
    ...base, OPENAI_TEXT_ENABLED: 'true', OPENAI_TEXT_BILLING_CONFIRMED: 'true'
  }).supported.includes('openai-api'))
})
