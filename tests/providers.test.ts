import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GeminiProvider } from '../src/providers/gemini.js'
import { OpenAICompatibleProvider } from '../src/providers/openai-compatible.js'
import { createProviderFromEnv, getProviderStatus } from '../src/providers/registry.js'

test('Gemini envia mensagem e interpreta resposta', async () => {
  const provider = new GeminiProvider(
    'test-key',
    'test-model',
    async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      assert.equal(body.contents[0].parts[0].text, 'Olá')

      return new Response(JSON.stringify({
        candidates: [{
          content: { parts: [{ text: 'Resposta Gemini' }] }
        }]
      }), { status: 200 })
    }
  )

  const result = await provider.generate({ message: 'Olá' })
  assert.equal(result.text, 'Resposta Gemini')
  assert.equal(result.provider, 'gemini')
})

test('API compatível envia mensagem e interpreta resposta', async () => {
  const provider = new OpenAICompatibleProvider(
    'test-key',
    'https://example.com/v1',
    'test-model',
    async (url, init) => {
      assert.equal(url, 'https://example.com/v1/chat/completions')
      assert.equal(
        new Headers(init?.headers).get('Authorization'),
        'Bearer test-key'
      )

      return new Response(JSON.stringify({
        choices: [{
          message: { content: 'Resposta compatível' }
        }]
      }), { status: 200 })
    }
  )

  const result = await provider.generate({ message: 'Olá' })
  assert.equal(result.text, 'Resposta compatível')
})

test('Registro reconhece Gemini configurado', () => {
  const env = {
    VIVANT_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'test-key'
  }

  assert.ok(createProviderFromEnv(env))
  assert.equal(getProviderStatus(env).configured, true)
})

test('Registro não expõe provedor sem credenciais', () => {
  const env = { VIVANT_PROVIDER: 'gemini' }

  assert.equal(createProviderFromEnv(env), null)
  assert.equal(getProviderStatus(env).configured, false)
})

test('registro carrega múltiplos provedores configurados', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const providers = createProvidersFromEnv({
    VIVANT_PROVIDER: 'deepseek',
    GEMINI_API_KEY: 'gemini-test',
    DEEPSEEK_API_KEY: 'deepseek-test',
    DEEPSEEK_MODEL: 'deepseek-test-model',
    QWEN_API_KEY: 'qwen-test',
    QWEN_MODEL: 'qwen-test-model',
    MISTRAL_API_KEY: 'mistral-test',
    MISTRAL_MODEL: 'mistral-test-model'
  })

  assert.deepEqual(
    providers.map(provider => provider.name),
    ['deepseek', 'gemini', 'qwen', 'mistral']
  )
  assert.equal(providers[0].model, 'deepseek-test-model')
})

test('registro não cria provedor compatível sem modelo', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const providers = createProvidersFromEnv({
    DEEPSEEK_API_KEY: 'test-key'
  })

  assert.equal(providers.some(provider => provider.name === 'deepseek'), false)
})
