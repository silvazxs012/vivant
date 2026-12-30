import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GeminiProvider } from '../src/providers/gemini.js'
import { OpenAICompatibleProvider } from '../src/providers/openai-compatible.js'
import { createProviderFromEnv, getProviderStatus } from '../src/providers/registry.js'

test('example environment file has real lines and no duplicate keys', () => {
  const content = readFileSync('.env.example', 'utf8')
  assert.equal(content.includes('\\n'), false, 'example must not contain escaped newline sequences')
  const keys = content.split(/\r?\n/)
    .map(line => line.match(/^([A-Z][A-Z0-9_]*)=/)?.[1])
    .filter((key): key is string => Boolean(key))
  assert.equal(new Set(keys).size, keys.length, 'environment variable names must be unique')
})

test('Gemini envia mensagem e interpreta resposta', async () => {
  const provider = new GeminiProvider(
    'test-key',
    'test-model',
    async (url, init) => {
      assert.equal(String(url).includes('test-key'), false)
      assert.equal(new Headers(init?.headers).get('x-goog-api-key'), 'test-key')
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

test('Registro bloqueia Gemini mesmo quando configurado', () => {
  const env = {
    VIVANT_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'test-key'
  }

  assert.equal(createProviderFromEnv(env), null)
  assert.equal(getProviderStatus(env).configured, false)
})

test('Registro habilita Gemini somente com confirmação explícita de gratuidade', () => {
  const withoutConfirmation = createProviderFromEnv({
    VIVANT_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'test-key',
    GEMINI_MODEL: 'test-model'
  })
  assert.equal(withoutConfirmation, null)

  const withConfirmation = createProviderFromEnv({
    VIVANT_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'test-key',
    GEMINI_MODEL: 'test-model',
    GEMINI_FREE_TIER_CONFIRMED: 'true'
  })
  assert.equal(withConfirmation?.name, 'gemini')
  assert.equal(withConfirmation?.model, 'test-model')
  assert.equal(getProviderStatus({
    VIVANT_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'test-key',
    GEMINI_MODEL: 'test-model',
    GEMINI_FREE_TIER_CONFIRMED: 'true'
  }).supported.includes('gemini'), true)
})

test('Registro não expõe provedor sem credenciais', () => {
  const env = { VIVANT_PROVIDER: 'gemini' }

  assert.equal(createProviderFromEnv(env), null)
  assert.equal(getProviderStatus(env).configured, false)
})

test('registro carrega múltiplos provedores configurados', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const providers = createProvidersFromEnv({
    VIVANT_PROVIDER: 'groq',
    GEMINI_API_KEY: 'gemini-test',
    DEEPSEEK_API_KEY: 'deepseek-test',
    DEEPSEEK_MODEL: 'deepseek-test-model',
    QWEN_API_KEY: 'qwen-test',
    QWEN_MODEL: 'qwen-test-model',
    MISTRAL_API_KEY: 'mistral-test',
    MISTRAL_MODEL: 'mistral-test-model',
    DEEPSEEK_FREE_TIER_CONFIRMED: 'true',
    QWEN_FREE_TIER_CONFIRMED: 'true',
    MISTRAL_FREE_TIER_CONFIRMED: 'true',
    GROQ_API_KEY: 'groq-test',
    GROQ_MODEL: 'groq-test-model',
    GROQ_FREE_TIER_CONFIRMED: 'true',
    OPENROUTER_API_KEY: 'router-test',
    OPENROUTER_MODEL: 'openrouter/free',
    OPENROUTER_FREE_TIER_CONFIRMED: 'true'
  })

  assert.deepEqual(
    providers.map(provider => provider.name),
    ['groq', 'openrouter']
  )
  assert.equal(providers[0].model, 'groq-test-model')
})

test('bloqueia provedores compatíveis sem confirmação explícita de gratuidade', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const providers = createProvidersFromEnv({
    GEMINI_API_KEY: 'gemini-test',
    DEEPSEEK_API_KEY: 'deepseek-test',
    DEEPSEEK_MODEL: 'deepseek-model',
    QWEN_API_KEY: 'qwen-test',
    QWEN_MODEL: 'qwen-model',
    MISTRAL_API_KEY: 'mistral-test',
    MISTRAL_MODEL: 'mistral-model',
    OPENAI_COMPATIBLE_API_KEY: 'generic-test',
    OPENAI_COMPATIBLE_BASE_URL: 'https://example.com/v1',
    OPENAI_COMPATIBLE_MODEL: 'generic-model'
  })

  assert.deepEqual(providers.map(provider => provider.name), [])
})

test('registro não cria provedor compatível sem modelo', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const providers = createProvidersFromEnv({
    DEEPSEEK_API_KEY: 'test-key'
  })

  assert.equal(providers.some(provider => provider.name === 'deepseek'), false)
})


test('registro habilita Groq somente com confirmação do plano gratuito', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const withoutConfirmation = createProvidersFromEnv({
    GROQ_API_KEY: 'test-key',
    GROQ_MODEL: 'test-model'
  })

  assert.equal(withoutConfirmation.some(p => p.name === 'groq'), false)

  const withConfirmation = createProvidersFromEnv({
    GROQ_API_KEY: 'test-key',
    GROQ_MODEL: 'test-model',
    GROQ_FREE_TIER_CONFIRMED: 'true'
  })

  assert.equal(withConfirmation.some(p => p.name === 'groq'), true)
})

test('registro aceita OpenRouter gratuito', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const providers = createProvidersFromEnv({
    OPENROUTER_API_KEY: 'test-key',
    OPENROUTER_MODEL: 'provider/model:free',
    OPENROUTER_FREE_TIER_CONFIRMED: 'true'
  })

  assert.equal(providers.some(p => p.name === 'openrouter'), true)
})

test('registro bloqueia modelos pagos do OpenRouter', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')

  const providers = createProvidersFromEnv({
    OPENROUTER_API_KEY: 'test-key',
    OPENROUTER_MODEL: 'provider/model-paid',
    OPENROUTER_FREE_TIER_CONFIRMED: 'true'
  })

  assert.equal(providers.some(p => p.name === 'openrouter'), false)
})


test('Groq usa adaptador compatível e interpreta resposta simulada', async () => {
  const provider = new OpenAICompatibleProvider(
    'groq-test-key',
    'https://api.groq.com/openai/v1',
    'openai/gpt-oss-20b',
    async (url, init) => {
      assert.equal(
        url,
        'https://api.groq.com/openai/v1/chat/completions'
      )
      assert.equal(init?.method, 'POST')
      assert.equal(
        new Headers(init?.headers).get('Authorization'),
        'Bearer groq-test-key'
      )

      const body = JSON.parse(String(init?.body))
      assert.equal(body.model, 'openai/gpt-oss-20b')
      assert.deepEqual(body.messages, [
        { role: 'system', content: 'Você é a VIVANT.' },
        { role: 'user', content: 'Olá' }
      ])
      assert.equal(body.temperature, 0.2)
      assert.equal(body.max_tokens, 100)

      return new Response(JSON.stringify({
        choices: [{
          message: { content: 'Resposta simulada do Groq' }
        }]
      }), { status: 200 })
    },
    'groq'
  )

  const result = await provider.generate({
    system: 'Você é a VIVANT.',
    message: 'Olá',
    temperature: 0.2,
    maxTokens: 100
  })

  assert.equal(result.text, 'Resposta simulada do Groq')
  assert.equal(result.provider, 'groq')
  assert.equal(result.model, 'openai/gpt-oss-20b')
})

test('API compatível informa status HTTP mesmo quando corpo não é JSON', async () => {
  const provider = new OpenAICompatibleProvider(
    'test-key',
    'https://example.com/v1',
    'test-model',
    async () => new Response('<html>indisponível</html>', {
      status: 503,
      headers: { 'Content-Type': 'text/html' }
    })
  )

  await assert.rejects(
    provider.generate({ message: 'Olá' }),
    /HTTP 503: resposta não JSON/
  )
})

test('API compatível preserva mensagem de erro JSON do provedor', async () => {
  const provider = new OpenAICompatibleProvider(
    'test-key',
    'https://example.com/v1',
    'test-model',
    async () => new Response(JSON.stringify({
      error: { message: 'Limite de requisições excedido' }
    }), { status: 429 })
  )

  await assert.rejects(
    provider.generate({ message: 'Olá' }),
    /Limite de requisições excedido/
  )
})

test('API compatível rejeita resposta vazia e sinaliza truncamento', async () => {
  const empty = new OpenAICompatibleProvider(
    'test-key', 'https://example.com/v1', 'test-model',
    async () => new Response(JSON.stringify({
      choices: [{ message: { content: '' }, finish_reason: 'stop' }]
    }), { status: 200 })
  )
  await assert.rejects(empty.generate({ message: 'Olá' }), /sem texto/)

  const truncated = new OpenAICompatibleProvider(
    'test-key', 'https://example.com/v1', 'test-model',
    async () => new Response(JSON.stringify({
      choices: [{
        message: { content: 'Resposta cortada' },
        finish_reason: 'length'
      }]
    }), { status: 200 })
  )
  const result = await truncated.generate({ message: 'Olá' })
  assert.equal(result.incomplete, true)
})


test('status informa o provedor efetivamente selecionado quando o preferido não está disponível', () => {
  const status = getProviderStatus({
    VIVANT_PROVIDER: 'groq',
    OPENROUTER_API_KEY: 'router-test',
    OPENROUTER_MODEL: 'openrouter/free',
    OPENROUTER_FREE_TIER_CONFIRMED: 'true'
  })

  assert.equal(status.requested, 'groq')
  assert.equal(status.selected, 'openrouter')
  assert.equal(status.configured, true)
})


test('Muse via Puter permanece desativado por padrão mesmo com token presente', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')
  const providers = createProvidersFromEnv({
    PUTER_AUTH_TOKEN: 'test-token',
    PUTER_MODEL: 'meta/muse-glimmer-1.5'
  })
  assert.equal(providers.some(provider => provider.name === 'muse-puter'), false)
})

test('Muse via Puter exige confirmação explícita de gratuidade', async () => {
  const { createProvidersFromEnv } = await import('../src/providers/registry.js')
  const providers = createProvidersFromEnv({
    PUTER_ENABLED: 'true',
    PUTER_AUTH_TOKEN: 'test-token',
    PUTER_MODEL: 'meta/muse-glimmer-1.5'
  })
  assert.equal(providers.some(provider => provider.name === 'muse-puter'), false)
})

test('Muse via Puter é registrado somente com opt-in, token e confirmação explícita', async () => {
  const { createProvidersFromEnv, getProviderStatus } = await import('../src/providers/registry.js')
  const env = {
    PUTER_ENABLED: 'true',
    PUTER_FREE_TIER_CONFIRMED: 'true',
    PUTER_AUTH_TOKEN: 'test-token',
    PUTER_MODEL: 'meta/muse-glimmer-1.5'
  }
  const providers = createProvidersFromEnv(env)
  const muse = providers.find(provider => provider.name === 'muse-puter')
  assert.ok(muse)
  assert.equal(muse.model, 'meta/muse-glimmer-1.5')
  assert.equal(getProviderStatus(env).supported.includes('muse-puter'), true)
})
