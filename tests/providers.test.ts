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
