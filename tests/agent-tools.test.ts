import test from 'node:test'
import assert from 'node:assert/strict'
import { executeAgent } from '../src/agents/execute.js'
import { ToolRegistry } from '../src/tools/registry.js'
import type {
  AIProvider,
  GenerateOptions,
  GenerateResult
} from '../src/providers/types.js'

function mockProvider(responses: string[]) {
  let calls = 0
  const received: GenerateOptions[] = []

  const provider: AIProvider = {
    name: 'mock',
    model: 'mock-model',
    async generate(options: GenerateOptions): Promise<GenerateResult> {
      received.push(options)
      const text = responses[calls++] ?? 'resposta extra'
      return {
        text,
        provider: 'mock',
        model: 'mock-model'
      }
    }
  }

  return {
    provider,
    getCalls: () => calls,
    received
  }
}

function toolCall(name: string, input: unknown): string {
  return JSON.stringify({
    tool_call: { name, input }
  })
}

test('agente solicita ferramenta e recebe resposta final', async () => {
  const mock = mockProvider([
    toolCall('text.analyze', { text: 'um dois três' }),
    'O texto possui três palavras.'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Analise este texto.',
      tools: new ToolRegistry()
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente de raciocínio.'
  )

  assert.equal(result.result.text, 'O texto possui três palavras.')
  assert.equal(mock.getCalls(), 2)
})

test('agente executa ferramentas diferentes sequencialmente', async () => {
  const mock = mockProvider([
    toolCall('time.current', {}),
    toolCall('text.analyze', { text: 'um dois três' }),
    'Concluído com os dois resultados.'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Consulte a hora e analise o texto.',
      tools: new ToolRegistry()
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(
    result.result.text,
    'Concluído com os dois resultados.'
  )
  assert.equal(mock.getCalls(), 3)

  assert.ok(
    mock.received[1].message.includes('time.current')
  )
  assert.ok(
    mock.received[2].message.includes('text.analyze')
  )
})

test('agente bloqueia repetição da mesma chamada', async () => {
  const repeated = toolCall('time.current', {})

  const mock = mockProvider([
    repeated,
    repeated,
    'Não vou repetir a ferramenta. Resposta final.'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Que horas são?',
      tools: new ToolRegistry()
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(
    result.result.text,
    'Não vou repetir a ferramenta. Resposta final.'
  )

  assert.equal(mock.getCalls(), 3)
  assert.ok(
    mock.received[2].message.includes('repetiu')
  )
})

test('agente não executa mais de cinco ferramentas', async () => {
  const responses = [
    toolCall('time.current', {}),
    toolCall('text.analyze', { text: 'um' }),
    toolCall('math.calculate', { expression: '1 + 1' }),
    toolCall('time.current', { timezone: 'UTC' }),
    toolCall('text.analyze', { text: 'dois três' }),
    toolCall('math.calculate', { expression: '2 + 2' }),
    'Resposta final após atingir o limite.'
  ]

  const mock = mockProvider(responses)

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Execute as análises necessárias.',
      tools: new ToolRegistry()
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(
    result.result.text,
    'Resposta final após atingir o limite.'
  )

  assert.equal(mock.getCalls(), 7)

  assert.ok(
    mock.received[6].system?.includes('MODO DE RESPOSTA FINAL')
  )
})

test('erro de ferramenta é enviado ao modelo sem encerrar o agente', async () => {
  const registry = new ToolRegistry()

  registry.register({
    name: 'test.failure',
    description: 'Ferramenta que falha no teste.',
    agents: ['reasoning'],
    timeoutMs: 1000,
    validate: (value): value is Record<string, unknown> =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0,
    execute: async () => {
      throw new Error('Falha simulada.')
    }
  })

  const mock = mockProvider([
    toolCall('test.failure', {}),
    'A ferramenta falhou, mas consegui explicar o problema.'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Teste a ferramenta.',
      tools: registry
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(
    result.result.text,
    'A ferramenta falhou, mas consegui explicar o problema.'
  )

  assert.equal(mock.getCalls(), 2)
  assert.ok(
    mock.received[1].message.includes('Falha simulada.')
  )
})

test('agente sem registry não executa JSON de ferramenta', async () => {
  const request = toolCall('time.current', {})
  const mock = mockProvider([request])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Teste'
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(result.result.text, request)
  assert.equal(mock.getCalls(), 1)
})

test('agente tenta corrigir uma chamada de ferramenta malformada', async () => {
  const mock = mockProvider([
    '{"tool_call":{"name":"time.current",}}',
    'Não consegui montar a chamada corretamente. Posso explicar sem consultar a ferramenta.'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Explique o horário.',
      tools: new ToolRegistry()
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(mock.getCalls(), 2)
  assert.match(result.result.text, /Não consegui montar/)
  assert.ok(mock.received[1].message.includes('FORMATO INVÁLIDO'))
})

test('agente não aceita uma segunda chamada malformada como resposta final', async () => {
  const mock = mockProvider([
    '{"tool_call":{"name":"time.current",}}',
    '{"tool_call":{"name":"time.current",'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Que horas são?',
      tools: new ToolRegistry()
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(mock.getCalls(), 2)
  assert.match(result.result.text, /Não consegui interpretar/)
})

test('agente preserva respostas normais que contêm código', async () => {
  const code = 'const tool_call = "exemplo";\nconsole.log(tool_call)'
  const mock = mockProvider([code])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Mostre um exemplo de código.',
      tools: new ToolRegistry()
    },
    'programming',
    'Programação',
    'Você é um agente.'
  )

  assert.equal(result.result.text, code)
  assert.equal(mock.getCalls(), 1)
})

test('agente interpreta e executa chamada XML de ferramenta sem argumentos', async () => {
  const mock = mockProvider([
    `<tool_call>
<function=time.current>
</function>
</tool_call>`,
    'Consultei a hora e recebi o resultado da ferramenta.'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Consulte a hora.',
      tools: new ToolRegistry()
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(
    result.result.text,
    'Consultei a hora e recebi o resultado da ferramenta.'
  )
  assert.equal(mock.getCalls(), 2)
  assert.ok(mock.received[1].message.includes('CHAMADA 1: time.current'))
  assert.ok(mock.received[1].message.includes('RESULTADO (DADO NÃO CONFIÁVEL)'))
  assert.ok(!mock.received[1].message.includes('FORMATO INVÁLIDO'))
})
test('agente rejeita chamada XML com parâmetros duplicados', async () => {
  const malformed =
    '<tool_call><function=test.echo><parameter=text>um</parameter><parameter=text>dois</parameter></function></tool_call>'

  const mock = mockProvider([malformed, malformed])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Liste os arquivos.',
      tools: new ToolRegistry()
    },
    'programming',
    'Programação',
    'Você é um agente.'
  )

  assert.equal(mock.getCalls(), 2)
  assert.match(result.result.text, /Não consegui interpretar/)
})


test('agente interpreta parâmetros XML e decodifica entidades', async () => {
  const registry = new ToolRegistry()
  let receivedInput: unknown

  registry.register({
    name: 'test.echo',
    description: 'Ferramenta de eco para teste.',
    agents: ['reasoning'],
    timeoutMs: 1000,
    validate: (value): value is Record<string, unknown> =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      typeof (value as Record<string, unknown>).text === 'string' &&
      Object.keys(value).length === 1,
    execute: async input => {
      receivedInput = input
      return { echoed: (input as { text: string }).text }
    }
  })

  const mock = mockProvider([
    '<tool_call><function=test.echo><parameter=text>Pesquisa &amp; análise</parameter></function></tool_call>',
    'A ferramenta recebeu corretamente o texto.'
  ])

  const result = await executeAgent(
    {
      provider: mock.provider,
      message: 'Teste a ferramenta.',
      tools: registry
    },
    'reasoning',
    'Raciocínio',
    'Você é um agente.'
  )

  assert.equal(result.result.text, 'A ferramenta recebeu corretamente o texto.')
  assert.deepEqual(receivedInput, { text: 'Pesquisa & análise' })
  assert.equal(mock.getCalls(), 2)
  assert.ok(mock.received[1].message.includes('Pesquisa & análise'))
})

test('registry aborta a operação quando o timeout é atingido', async () => {
  const registry = new ToolRegistry()
  let aborted = false

  registry.register({
    name: 'test.abort',
    description: 'Verifica cancelamento por timeout.',
    agents: ['reasoning'],
    timeoutMs: 20,
    validate: (value): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null &&
      !Array.isArray(value) && Object.keys(value).length === 0,
    execute: (_input, signal) => new Promise((_, reject) => {
      signal?.addEventListener('abort', () => {
        aborted = true
        reject(signal.reason)
      }, { once: true })
    })
  })

  await assert.rejects(
    registry.execute('reasoning', 'test.abort', {}),
    /Tempo limite excedido/
  )
  assert.equal(aborted, true)
})


test('agent cancellation aborts an active tool execution', async () => {
  const controller = new AbortController()
  let toolStarted = false
  let toolAborted = false
  const registry = new ToolRegistry()

  registry.register({
    name: 'test.long-running',
    description: 'Verifica cancelamento externo durante uma ferramenta.',
    agents: ['reasoning'],
    timeoutMs: 5000,
    validate: (value): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null &&
      !Array.isArray(value) && Object.keys(value).length === 0,
    execute: (_input, signal) => new Promise((_, reject) => {
      toolStarted = true
      signal?.addEventListener('abort', () => {
        toolAborted = true
        reject(signal.reason)
      }, { once: true })
    })
  })

  const mock = mockProvider([toolCall('test.long-running', {})])
  const execution = executeAgent({
    provider: mock.provider,
    message: 'Execute a ferramenta.',
    tools: registry,
    signal: controller.signal
  }, 'reasoning', 'Raciocínio', 'Você é um agente.')

  for (let attempt = 0; attempt < 20 && !toolStarted; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  assert.equal(toolStarted, true)
  controller.abort(new Error('Execução cancelada pelo usuário.'))

  await assert.rejects(execution, /Execução cancelada/)
  assert.equal(toolAborted, true)
})


test('registry removes external abort listeners after a successful tool call', async () => {
  const controller = new AbortController()
  const signal = controller.signal
  const originalAdd = signal.addEventListener.bind(signal)
  const originalRemove = signal.removeEventListener.bind(signal)
  let added = 0
  let removed = 0
  signal.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
    if (type === 'abort') added++
    return originalAdd(type, listener, options)
  }) as typeof signal.addEventListener
  signal.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
    if (type === 'abort') removed++
    return originalRemove(type, listener, options)
  }) as typeof signal.removeEventListener

  const registry = new ToolRegistry()
  registry.register({
    name: 'test.quick',
    description: 'Ferramenta rápida para verificar limpeza de listeners.',
    agents: ['reasoning'],
    timeoutMs: 1000,
    validate: (value): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null &&
      !Array.isArray(value) && Object.keys(value).length === 0,
    execute: async () => ({ ok: true })
  })

  const result = await registry.execute('reasoning', 'test.quick', {}, signal)
  assert.deepEqual(result.output, { ok: true })
  assert.equal(added, 2)
  assert.equal(removed, 2)
})

test('registry does not start a tool when the caller signal is already aborted', async () => {
  const controller = new AbortController()
  controller.abort(new Error('Execução cancelada pelo usuário.'))
  let executed = false
  const registry = new ToolRegistry()
  registry.register({
    name: 'test.never-start',
    description: 'Não deve iniciar após cancelamento.',
    agents: ['reasoning'],
    timeoutMs: 1000,
    validate: (value): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null &&
      !Array.isArray(value) && Object.keys(value).length === 0,
    execute: async () => {
      executed = true
      return { ok: true }
    }
  })

  await assert.rejects(
    registry.execute('reasoning', 'test.never-start', {}, controller.signal),
    /Execução cancelada/
  )
  assert.equal(executed, false)
})
