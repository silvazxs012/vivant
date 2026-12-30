import test from 'node:test'
import assert from 'node:assert/strict'
import { getAdaptiveGenerationConfig, isTaskComplexity } from '../src/intelligence/generation-config.js'
import { OpenAICompatibleProvider } from '../src/providers/openai-compatible.js'
import { GeminiProvider } from '../src/providers/gemini.js'

test('perfis adaptativos mantêm criatividade e orçamento específicos por agente', () => {
  const programming = getAdaptiveGenerationConfig('programming', 'complex', {})
  const reasoningIntermediate = getAdaptiveGenerationConfig('reasoning', 'intermediate', {})
  const communication = getAdaptiveGenerationConfig('communication', 'simple', {})

  assert.equal(programming.temperature, 0.15)
  assert.equal(programming.reasoningEffort, 'high')
  assert.equal(programming.maxTokens, 5625)
  assert.equal(reasoningIntermediate.reasoningEffort, 'medium')
  assert.equal(communication.temperature, 0.65)
  assert.equal(communication.maxTokens, 3750)
  assert.equal(communication.maxToolCalls, 4)
})

test('limites configuráveis são validados e limitados', () => {
  const config = getAdaptiveGenerationConfig('synthesis', 'complex', {
    VIVANT_MAX_OUTPUT_TOKENS: '6000',
    VIVANT_MAX_TOOL_CALLS: '2',
    VIVANT_AGENT_TIMEOUT_MS: '1'
  })

  assert.equal(config.maxTokens, 6000)
  assert.equal(config.maxToolCalls, 2)
  assert.equal(config.timeoutMs, 5000)
})

test('complexidade aceita somente valores conhecidos', () => {
  assert.equal(isTaskComplexity('simple'), true)
  assert.equal(isTaskComplexity('complex'), true)
  assert.equal(isTaskComplexity('extreme'), false)
})

test('adaptador OpenAI-compatible envia somente parâmetros explicitamente configurados', async () => {
  let body: Record<string, unknown> = {}
  const provider = new OpenAICompatibleProvider(
    'test-key',
    'https://example.com/v1',
    'test-model',
    async (_url, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>
      return new Response(JSON.stringify({
        choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }]
      }), { status: 200 })
    }
  )

  await provider.generate({
    message: 'Retorne JSON',
    temperature: 0.2,
    topP: 1,
    presencePenalty: 0,
    frequencyPenalty: 0.1,
    stop: ['FIM'],
    seed: 42,
    responseFormat: 'json'
  })

  assert.equal(body.temperature, 0.2)
  assert.equal(body.top_p, 1)
  assert.equal(body.presence_penalty, 0)
  assert.equal(body.frequency_penalty, 0.1)
  assert.deepEqual(body.stop, ['FIM'])
  assert.equal(body.seed, 42)
  assert.deepEqual(body.response_format, { type: 'json_object' })
})

test('adaptador Gemini traduz parâmetros para generationConfig', async () => {
  let body: Record<string, unknown> = {}
  const provider = new GeminiProvider(
    'test-key',
    'test-model',
    async (_url, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }]
      }), { status: 200 })
    }
  )

  await provider.generate({
    message: 'Retorne JSON',
    temperature: 0.2,
    topP: 0.9,
    presencePenalty: 0.1,
    frequencyPenalty: 0.2,
    stop: ['FIM'],
    seed: 7,
    responseFormat: 'json'
  })

  assert.deepEqual(body.generationConfig, {
    temperature: 0.2,
    topP: 0.9,
    presencePenalty: 0.1,
    frequencyPenalty: 0.2,
    stopSequences: ['FIM'],
    seed: 7,
    responseMimeType: 'application/json'
  })
})


test('complexidade ajusta temperatura e topP; seed e stop são opcionais e validados', () => {
  const simple = getAdaptiveGenerationConfig('reasoning', 'simple', {})
  const complex = getAdaptiveGenerationConfig('reasoning', 'complex', {})
  const configured = getAdaptiveGenerationConfig('programming', 'complex', {
    VIVANT_GENERATION_SEED: '42',
    VIVANT_STOP_SEQUENCES: 'FIM,END'
  })

  assert.equal(simple.temperature, 0.15)
  assert.equal(complex.temperature, 0.25)
  assert.equal(simple.topP, 0.98)
  assert.equal(complex.topP, 0.95)
  assert.equal(configured.seed, 42)
  assert.deepEqual(configured.stop, ['FIM', 'END'])
  const multiline = getAdaptiveGenerationConfig('programming', 'simple', { VIVANT_STOP_SEQUENCES: ['FIM', 'INVALID'].join(String.fromCharCode(10)) })
  assert.equal(multiline.stop, undefined)
})

test('seed inválido é ignorado e complexidade desconhecida usa perfil intermediário', () => {
  const config = getAdaptiveGenerationConfig('reasoning', 'unexpected' as never, {
    VIVANT_GENERATION_SEED: '-1'
  })
  assert.equal(config.seed, undefined)
  assert.equal(config.temperature, 0.2)
  assert.equal(config.topP, 1)
})
