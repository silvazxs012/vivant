import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { AGENTS, getAgent } from '../src/agents/catalog.js'
import { classifyTask, selectAgents } from '../src/orchestrator/router.js'
import { runOrchestration, orderProvidersForAgent } from '../src/orchestrator/index.js'
import { buildCollaborativeContext } from '../src/orchestrator/index.js'
import type { AIProvider, GenerateOptions, GenerateResult } from '../src/providers/types.js'
import { getProviderHealthRegistry, ProviderHealthRegistry } from '../src/providers/health.js'

beforeEach(() => getProviderHealthRegistry().reset())


test('preserves ChatGPT as primary while learned feedback reorders fallback providers', () => {
  const providers: AIProvider[] = ['chatgpt', 'groq', 'gemini', 'openrouter'].map(name => ({
    name,
    model: `${name}-model`,
    async generate(): Promise<GenerateResult> {
      return { text: 'ok', provider: name, model: `${name}-model` }
    }
  }))

  const learned = orderProvidersForAgent(providers, 'research', ['groq', 'gemini', 'unknown'])
  assert.deepEqual(learned.map(provider => provider.name), [
    'chatgpt', 'groq', 'gemini', 'openrouter'
  ])

  const previous = process.env.VIVANT_PROVIDER
  process.env.VIVANT_PROVIDER = 'openrouter'
  try {
    const explicit = orderProvidersForAgent(providers, 'research', ['groq'])
    assert.equal(explicit[0].name, 'openrouter')
    assert.equal(explicit[1].name, 'chatgpt')
    assert.equal(explicit[2].name, 'groq')
  } finally {
    if (previous === undefined) delete process.env.VIVANT_PROVIDER
    else process.env.VIVANT_PROVIDER = previous
  }
})

test('contexto colaborativo usa quebras de linha reais', () => {
  const context = buildCollaborativeContext(
    'Pedido original',
    new Map([['research', 'Descoberta importante']])
  )

  assert.ok(context.includes('\nCONTEXTO COMPARTILHADO DA EQUIPE:\n'))
  assert.ok(context.includes('\n[Contribuição concluída: research]\n'))
  assert.ok(context.includes('Descoberta importante'))
  assert.equal(context.includes('\\n[Contribuição'), false)
})

test('catálogo possui sete agentes especializados', () => {
  assert.equal(AGENTS.length, 7)
  assert.ok(getAgent('reasoning'))
  assert.ok(getAgent('research'))
  assert.ok(getAgent('programming'))
  assert.ok(getAgent('communication'))
  assert.ok(getAgent('media'))
  assert.ok(getAgent('audit'))
  assert.ok(getAgent('synthesis'))
})

test('roteador identifica programação', () => {
  assert.equal(classifyTask('Crie uma API em TypeScript'), 'programming')
})

test('roteador identifica pesquisa', () => {
  assert.equal(classifyTask('Pesquise informações sobre o assunto'), 'research')
})

test('roteador identifica comunicação', () => {
  assert.equal(classifyTask('Escreva um email profissional'), 'communication')
})

test('roteador usa raciocínio como padrão', () => {
  assert.equal(classifyTask('Explique como funciona a gravidade'), 'reasoning')
})

test('seleção inclui auditoria e síntese', () => {
  const agents = selectAgents('Crie um aplicativo')
  assert.deepEqual(agents, ['programming', 'audit', 'synthesis'])
})

test('orquestrador executa agentes e consolida resposta', async () => {
  const calls: GenerateOptions[] = []

  const provider: AIProvider = {
    name: 'mock',
    model: 'mock-model',
    async generate(options): Promise<GenerateResult> {
      calls.push(options)

      return {
        text: options.system?.includes('sintetizador central')
          ? 'Resposta final consolidada.'
          : 'Análise do agente concluída.',
        provider: 'mock',
        model: 'mock-model'
      }
    }
  }

  const result = await runOrchestration(
    provider,
    'Crie um aplicativo completo com arquitetura e implementação detalhada'
  )

  assert.equal(result.text, 'Resposta final consolidada.')
  assert.equal(result.complexity, 'complex')
  assert.ok(result.executions >= 4)
  assert.ok(result.agents.includes('programming'))
  assert.ok(result.agents.includes('audit'))
  assert.ok(result.agents.includes('synthesis'))
  const agentCalls = calls.filter(call => !call.system?.includes('planejador de execução'))
  assert.equal(agentCalls.length, result.executions)
  assert.equal(result.provider, 'mock')
  assert.equal(result.taskType, 'synthesis')
  assert.equal(result.intentType, 'programming')
})


test('fallback troca de provedor quando a geração falha', async () => {
  let primaryAttempts = 0
  let fallbackAttempts = 0

  const primary: AIProvider = {
    name: 'groq',
    model: 'primary-model',
    async generate(): Promise<GenerateResult> {
      primaryAttempts++
      throw new Error('Provedor principal indisponível')
    }
  }

  const fallback: AIProvider = {
    name: 'openrouter',
    model: 'fallback-model',
    async generate(options): Promise<GenerateResult> {
      fallbackAttempts++

      return {
        text: options.system?.includes('sintetizador central')
          ? 'Resposta final pelo fallback.'
          : 'Análise pelo fallback.',
        provider: 'openrouter',
        model: 'fallback-model'
      }
    }
  }

  const result = await runOrchestration(
    [primary, fallback],
    'Crie um aplicativo completo com arquitetura e implementação detalhada'
  )

  assert.ok(primaryAttempts > 0)
  assert.ok(fallbackAttempts > 0)
  assert.equal(result.text, 'Resposta final pelo fallback.')
  assert.equal(result.provider, 'openrouter')
  assert.equal(result.model, 'fallback-model')
})


test('roteamento prioriza especialidade e fallback segue a ordem definida', async () => {
  const attempts: string[] = []

  function makeProvider(name: string): AIProvider {
    return {
      name,
      model: `${name}-model`,
      async generate(options): Promise<GenerateResult> {
        attempts.push(name)

        if (name === 'groq') {
          throw new Error('Falha simulada do Groq')
        }

        return {
          text: options.system?.includes('sintetizador central')
            ? 'Resposta final pelo provedor disponível.'
            : 'Análise concluída.',
          provider: name,
          model: `${name}-model`
        }
      }
    }
  }

  const result = await runOrchestration(
    [
      makeProvider('gemini'),
      makeProvider('groq'),
      makeProvider('openrouter')
    ],
    'Crie um sistema completo com arquitetura complexa e integração ponta a ponta em TypeScript',
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    new ProviderHealthRegistry()
  )

  assert.ok(attempts.includes('groq'))
  assert.ok(attempts.includes('gemini'))
  assert.equal(result.text, 'Resposta final pelo provedor disponível.')
  assert.equal(result.provider, 'gemini')
})


test('ChatGPT permanece primário e Gemini entra como auxiliar', () => {
  const providers: AIProvider[] = [
    { name: 'chatgpt', model: 'gpt-test', async generate() {
      return { text: '', provider: 'chatgpt', model: 'gpt-test' }
    }},
    { name: 'gemini', model: 'gemini-test', async generate() {
      return { text: '', provider: 'gemini', model: 'gemini-test' }
    }},
    { name: 'groq', model: 'groq-test', async generate() {
      return { text: '', provider: 'groq', model: 'groq-test' }
    }}
  ]

  const ordered = orderProvidersForAgent(providers, 'programming')
  assert.deepEqual(
    ordered.map(provider => provider.name),
    ['chatgpt', 'groq', 'gemini']
  )
})

test('resultados dos especialistas chegam à auditoria e à síntese', async () => {
  let auditReceivedSpecialist = false
  let synthesisReceivedAudit = false

  const provider: AIProvider = {
    name: 'collaboration-test',
    model: 'collaboration-model',
    async generate(options): Promise<GenerateResult> {
      const system = options.system || ''

      if (system.includes('auditor independente')) {
        auditReceivedSpecialist =
          options.message.includes('RESULTADO_DO_ESPECIALISTA')
        return {
          text: 'RESULTADO_DA_AUDITORIA',
          provider: this.name,
          model: this.model
        }
      }

      if (system.includes('sintetizador central')) {
        synthesisReceivedAudit =
          options.message.includes('RESULTADO_DA_AUDITORIA') &&
          options.message.includes('RESULTADO_DO_ESPECIALISTA')
        return {
          text: 'RESPOSTA_FINAL_COLABORATIVA',
          provider: this.name,
          model: this.model
        }
      }

      return {
        text: 'RESULTADO_DO_ESPECIALISTA',
        provider: this.name,
        model: this.model
      }
    }
  }

  const result = await runOrchestration(
    provider,
    'Crie um aplicativo completo com arquitetura e implementação detalhada'
  )

  assert.equal(auditReceivedSpecialist, true)
  assert.equal(synthesisReceivedAudit, true)
  assert.equal(result.text, 'RESPOSTA_FINAL_COLABORATIVA')
})


test('cada especialista recebe sua tarefa específica e o pedido original', async () => {
  const messages: string[] = []
  const provider: AIProvider = {
    name: 'task-context-test',
    model: 'task-context-model',
    async generate(options): Promise<GenerateResult> {
      messages.push(options.message)
      return {
        text: options.system?.includes('sintetizador central')
          ? 'Síntese concluída.'
          : 'Análise concluída.',
        provider: this.name,
        model: this.model
      }
    }
  }

  const original = 'Compare opções de API e pesquise dados atuais para desenvolver uma solução.'
  await runOrchestration(provider, original)

  assert.ok(messages.some(message =>
    message.includes('TAREFA ATRIBUÍDA AO AGENTE (research)') &&
    message.includes('Pesquisar evidências e fontes relevantes')
  ))
  assert.ok(messages.some(message =>
    message.includes('TAREFA ATRIBUÍDA AO AGENTE (programming)') &&
    message.includes('Inspecionar ou projetar a implementação técnica')
  ))
  assert.ok(messages.every(message => message.includes(original)))
})

test('fallback descarta resposta incompleta e tenta o próximo provedor', async () => {
  const { createFallbackProvider } = await import('../src/orchestrator/index.js')
  const attempts: string[] = []
  const primary: AIProvider = {
    name: 'groq',
    model: 'primary-model',
    async generate(): Promise<GenerateResult> {
      attempts.push('groq')
      return {
        text: 'Resposta truncada',
        provider: 'groq',
        model: 'primary-model',
        finishReason: 'length',
        incomplete: true
      }
    }
  }
  const fallback: AIProvider = {
    name: 'openrouter',
    model: 'fallback-model',
    async generate(): Promise<GenerateResult> {
      attempts.push('openrouter')
      return {
        text: 'Resposta completa',
        provider: 'openrouter',
        model: 'fallback-model'
      }
    }
  }

  const result = await createFallbackProvider(
    [primary, fallback], 'programming', new Set(), new ProviderHealthRegistry()
  ).generate({ message: 'Teste' })

  assert.deepEqual(attempts, ['groq', 'openrouter'])
  assert.equal(result.text, 'Resposta completa')
  assert.equal(result.provider, 'openrouter')
})


test('fallback rejeita resposta incompleta mesmo com um único provedor', async () => {
  const { createFallbackProvider } = await import('../src/orchestrator/index.js')
  const provider: AIProvider = {
    name: 'custom',
    model: 'custom-model',
    async generate(): Promise<GenerateResult> {
      return {
        text: 'Resposta parcial',
        provider: 'custom',
        model: 'custom-model',
        finishReason: 'length',
        incomplete: true
      }
    }
  }

  await assert.rejects(
    createFallbackProvider(provider, 'programming', new Set())
      .generate({ message: 'Teste' }),
    /Resposta incompleta/
  )
})

test('fallback rejeita resposta vazia mesmo com um único provedor', async () => {
  const { createFallbackProvider } = await import('../src/orchestrator/index.js')
  const provider: AIProvider = {
    name: 'custom',
    model: 'custom-model',
    async generate(): Promise<GenerateResult> {
      return {
        text: '   ',
        provider: 'custom',
        model: 'custom-model'
      }
    }
  }

  await assert.rejects(
    createFallbackProvider(provider, 'programming', new Set())
      .generate({ message: 'Teste' }),
    /Resposta incompleta/
  )
})

test('continues a prior workspace and supplies conversation history to agents', async () => {
  const { WorkspaceStore } = await import('../src/workspace/store.js')
  const store = new WorkspaceStore(':memory:')
  const seenMessages: string[] = []
  const provider: AIProvider = {
    name: 'multi-turn-test',
    model: 'multi-turn-model',
    async generate(options): Promise<GenerateResult> {
      seenMessages.push(options.message)
      return {
        text: options.system?.includes('sintetizador central')
          ? 'Resposta anterior preservada.'
          : 'Contribuição anterior.',
        provider: this.name,
        model: this.model
      }
    }
  }

  try {
    const first = await runOrchestration(provider, 'Crie um aplicativo para organizar tarefas.', undefined, store)
    assert.ok(first.workspaceId)
    const second = await runOrchestration(
      provider,
      'Agora adicione uma versão em Python.',
      undefined,
      store,
      undefined,
      first.workspaceId!
    )
    assert.equal(second.workspaceId, first.workspaceId)
    assert.ok(seenMessages.some(message =>
      message.includes('Crie um aplicativo para organizar tarefas.')
    ))
    assert.ok(seenMessages.some(message =>
      message.includes('Contribuição anterior.')
    ))
    const history = store.getWorkspace(first.workspaceId!)
    assert.equal(history?.messages.filter((item: any) => item.sender === 'user').length, 2)
    assert.equal(store.listWorkspaces().length, 1)
  } finally {
    store.close()
  }
})

test('honors an explicitly selected provider before agent fallback priorities', () => {
  const previous = process.env.VIVANT_PROVIDER
  process.env.VIVANT_PROVIDER = 'chatgpt'
  try {
    const providers: AIProvider[] = [
      { name: 'groq', model: 'groq-model', async generate() {
        return { text: 'x', provider: 'groq', model: 'groq-model' }
      }},
      { name: 'chatgpt', model: 'chatgpt-model', async generate() {
        return { text: 'x', provider: 'chatgpt', model: 'chatgpt-model' }
      }},
      { name: 'openrouter', model: 'openrouter-model', async generate() {
        return { text: 'x', provider: 'openrouter', model: 'openrouter-model' }
      }}
    ]
    assert.equal(orderProvidersForAgent(providers, 'programming')[0].name, 'chatgpt')
  } finally {
    if (previous === undefined) delete process.env.VIVANT_PROVIDER
    else process.env.VIVANT_PROVIDER = previous
  }
})


test('roteamento mantém ChatGPT primário e usa feedback para ordenar auxiliares', () => {
  const providers: AIProvider[] = [
    { name: 'groq', model: 'groq-model', async generate() { return { text: 'ok', provider: 'groq', model: 'groq-model' } } },
    { name: 'openrouter', model: 'openrouter-model', async generate() { return { text: 'ok', provider: 'openrouter', model: 'openrouter-model' } } },
    { name: 'chatgpt', model: 'chatgpt-model', async generate() { return { text: 'ok', provider: 'chatgpt', model: 'chatgpt-model' } } }
  ]
  const ordered = orderProvidersForAgent(providers, 'programming', ['openrouter'])
  assert.deepEqual(ordered.map(provider => provider.name), ['chatgpt', 'openrouter', 'groq'])
})


test('allocates larger output budgets to content creation and final synthesis', async () => {
  const budgets = new Map<string, number>()
  const provider: AIProvider = {
    name: 'token-budget-test',
    model: 'token-budget-model',
    async generate(options): Promise<GenerateResult> {
      const system = options.system || ''
      const agent = system.includes('sintetizador central')
        ? 'synthesis'
        : system.includes('agente de comunicação')
          ? 'communication'
          : 'other'
      budgets.set(agent, options.maxTokens || 0)
      return {
        text: agent === 'synthesis' ? 'Produto final completo.' : 'Contribuição concluída.',
        provider: this.name,
        model: this.model
      }
    }
  }

  const result = await runOrchestration(
    provider,
    'Crie um produto digital low ticket completo para vender em janeiro, com conteúdo, oferta e estratégia de vendas.'
  )

  assert.equal(result.text, 'Produto final completo.')
  assert.equal(budgets.get('communication'), 6250)
  assert.equal(budgets.get('synthesis'), 10240)
})


test('content creation prompts require real deliverables and forbid fabricated files or testimonials', () => {
  const communication = getAgent('communication')?.systemPrompt || ''
  const synthesis = getAgent('synthesis')?.systemPrompt || ''

  assert.match(communication, /material real que o comprador receberá/)
  assert.match(communication, /sem que uma ferramenta tenha realmente gerado/)
  assert.match(communication, /Não invente depoimentos/)
  assert.match(synthesis, /escreva o conteúdo que o comprador receberá/)
  assert.match(synthesis, /se nenhuma ferramenta tiver criado o arquivo/)
  assert.match(synthesis, /preços em reais/)
})


test('continues with available agent results when one specialist fails', async () => {
  let synthesisSawFailure = false
  const provider: AIProvider = {
    name: 'partial-result-test',
    model: 'partial-result-model',
    async generate(options): Promise<GenerateResult> {
      const system = options.system || ''
      if (system.includes('agente de pesquisa')) {
        throw new Error('Falha simulada de pesquisa')
      }
      if (system.includes('sintetizador central')) {
        synthesisSawFailure = options.message.includes('Falha simulada de pesquisa')
        return {
          text: 'Produto final criado com as contribuições disponíveis e ressalva sobre a pesquisa.',
          provider: this.name,
          model: this.model
        }
      }
      return {
        text: 'Conteúdo utilizável produzido pelo especialista.',
        provider: this.name,
        model: this.model
      }
    }
  }

  const result = await runOrchestration(
    provider,
    'Crie um produto digital low ticket completo com pesquisa de mercado, conteúdo e estratégia de vendas.'
  )

  assert.equal(synthesisSawFailure, true)
  assert.match(result.text, /Produto final criado/)
  assert.ok(result.executions >= 2)
})


test('todos os agentes aplicam as regras globais de qualidade e honestidade', () => {
  for (const agent of AGENTS) {
    assert.ok(agent.systemPrompt.includes('objetivo real do usuário'), agent.id)
    assert.ok(agent.systemPrompt.includes('informação indispensável'), agent.id)
    assert.ok(agent.systemPrompt.includes('resultados efetivamente retornados'), agent.id)
    assert.ok(agent.systemPrompt.includes('Não invente fatos'), agent.id)
  }
})


test('Muse via Puter é aceito como fallback, mas fica depois dos provedores principais', () => {
  const providers: AIProvider[] = ['chatgpt', 'groq', 'gemini', 'openrouter', 'muse-puter'].map(name => ({
    name,
    model: name + '-model',
    async generate(): Promise<GenerateResult> {
      return { text: 'ok', provider: name, model: name + '-model' }
    }
  }))
  const ordered = orderProvidersForAgent(providers, 'programming', [])
  assert.deepEqual(ordered.map(provider => provider.name), [
    'chatgpt', 'groq', 'gemini', 'openrouter', 'muse-puter'
  ])
})
