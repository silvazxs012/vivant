import test from 'node:test'
import assert from 'node:assert/strict'
import { GeminiProvider } from '../src/providers/gemini.js'
import { OpenAICompatibleProvider } from '../src/providers/openai-compatible.js'

test('Gemini usa systemInstruction e não impõe maxOutputTokens por padrão', async () => {
  let sent: any

  const provider = new GeminiProvider(
    'test-key',
    'gemini-test',
    async (_url, init) => {
      sent = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({
        candidates: [{
          content: { parts: [{ text: 'Resposta completa.' }] },
          finishReason: 'STOP'
        }]
      }), { status: 200 })
    }
  )

  const result = await provider.generate({
    system: 'Você é um agente.',
    message: 'Faça a tarefa.'
  })

  assert.equal(sent.systemInstruction.parts[0].text, 'Você é um agente.')
  assert.equal(sent.contents.length, 1)
  assert.equal(sent.generationConfig.maxOutputTokens, undefined)
  assert.equal(result.incomplete, false)
  assert.equal(result.finishReason, 'STOP')
})

test('Gemini identifica MAX_TOKENS como resposta incompleta', async () => {
  const provider = new GeminiProvider(
    'test-key',
    'gemini-test',
    async () => new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: 'Trecho parcial.' }] },
        finishReason: 'MAX_TOKENS'
      }]
    }), { status: 200 })
  )

  const result = await provider.generate({ message: 'Tarefa' })

  assert.equal(result.text, 'Trecho parcial.')
  assert.equal(result.incomplete, true)
})

test('OpenAI compatível não envia max_tokens por padrão', async () => {
  let sent: any

  const provider = new OpenAICompatibleProvider(
    'test-key',
    'https://example.test/v1',
    'model-test',
    async (_url, init) => {
      sent = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({
        choices: [{
          message: { content: 'Resposta completa.' },
          finish_reason: 'stop'
        }]
      }), { status: 200 })
    },
    'groq'
  )

  const result = await provider.generate({ message: 'Tarefa' })

  assert.equal(sent.max_tokens, undefined)
  assert.equal(result.incomplete, false)
  assert.equal(result.finishReason, 'stop')
})

test('OpenAI compatível preserva texto e identifica finish_reason length', async () => {
  const provider = new OpenAICompatibleProvider(
    'test-key',
    'https://example.test/v1',
    'model-test',
    async () => new Response(JSON.stringify({
      choices: [{
        message: { content: 'Resposta cortada.' },
        finish_reason: 'length'
      }]
    }), { status: 200 }),
    'openrouter'
  )

  const result = await provider.generate({ message: 'Tarefa' })

  assert.equal(result.text, 'Resposta cortada.')
  assert.equal(result.incomplete, true)
  assert.equal(result.finishReason, 'length')
})


test('Gemini preserva status HTTP quando a API retorna HTML', async () => {
  const provider = new GeminiProvider(
    'test-key',
    'gemini-test',
    async () => new Response('<html>Unauthorized</html>', {
      status: 401,
      headers: { 'Content-Type': 'text/html' }
    })
  )

  await assert.rejects(
    provider.generate({ message: 'Tarefa' }),
    /Gemini HTTP 401: resposta não JSON/
  )
})

test('Gemini rejeita JSON inválido em resposta HTTP bem-sucedida', async () => {
  const provider = new GeminiProvider(
    'test-key',
    'gemini-test',
    async () => new Response('{invalid json', { status: 200 })
  )

  await assert.rejects(
    provider.generate({ message: 'Tarefa' }),
    /Gemini retornou uma resposta JSON inválida/
  )
})
