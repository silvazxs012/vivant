import type { AIProvider, FetchFunction, GenerateOptions, GenerateResult } from './types.js'

interface ResponsesPayload {
  id?: string
  status?: string
  output_text?: string
  output?: Array<{
    type?: string
    content?: Array<{ type?: string; text?: string; refusal?: string }>
  }>
  incomplete_details?: { reason?: string } | null
  error?: { message?: string }
}

function extractOutputText(data: ResponsesPayload): string {
  if (typeof data.output_text === 'string') return data.output_text.trim()
  return (data.output || [])
    .filter(item => item.type === 'message')
    .flatMap(item => item.content || [])
    .filter(part =>
      (part.type === 'output_text' && typeof part.text === 'string') ||
      (part.type === 'refusal' && typeof part.refusal === 'string')
    )
    .map(part => part.type === 'refusal' ? part.refusal || '' : part.text || '')
    .join('')
    .trim()
}

export class OpenAIResponsesProvider implements AIProvider {
  readonly name = 'openai-api'

  constructor(
    private readonly apiKey: string,
    public readonly model: string,
    private readonly request: FetchFunction = fetch
  ) {
    if (typeof apiKey !== 'string' || apiKey.trim().length < 20) {
      throw new Error('OPENAI_API_KEY inválida.')
    }
    if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(model)) {
      throw new Error('OPENAI_TEXT_MODEL inválido.')
    }
  }

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    if (typeof options.message !== 'string' || !options.message.trim()) {
      throw new Error('A mensagem para OpenAI não pode estar vazia.')
    }

    const timeoutMs = Number.isInteger(options.timeoutMs) && (options.timeoutMs || 0) >= 1000
      ? Math.min(options.timeoutMs || 60000, 180000)
      : 60000
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)

    const reasoningModel = /^(gpt-[5-9]|o[1-9])/i.test(this.model)
    const body: Record<string, unknown> = {
      model: this.model,
      input: options.message,
      store: false
    }

    if (options.system) body.instructions = options.system
    if (Number.isInteger(options.maxTokens) && (options.maxTokens || 0) > 0) {
      body.max_output_tokens = options.maxTokens
    }
    if (reasoningModel && options.reasoningEffort) {
      body.reasoning = { effort: options.reasoningEffort }
    }
    if (!reasoningModel) {
      if (options.temperature !== undefined) body.temperature = options.temperature
      if (options.topP !== undefined) body.top_p = options.topP
    }
    if (options.responseFormat === 'json') {
      body.text = { format: { type: 'json_object' } }
    }

    const response = await this.request('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal
    })

    const raw = await response.text()
    let data: ResponsesPayload
    try {
      data = raw ? JSON.parse(raw) as ResponsesPayload : {}
    } catch {
      throw new Error(response.ok
        ? 'OpenAI Responses API retornou JSON inválido.'
        : `OpenAI API HTTP ${response.status}: resposta não JSON`)
    }

    if (!response.ok) {
      const detail = typeof data.error?.message === 'string'
        ? data.error.message.slice(0, 500)
        : ''
      throw new Error(detail || `OpenAI Responses API HTTP ${response.status}`)
    }

    if (data.status === 'failed') {
      throw new Error(data.error?.message || 'OpenAI Responses API informou falha.')
    }

    const text = extractOutputText(data)
    if (!text) {
      const reason = data.incomplete_details?.reason || data.status || 'desconhecido'
      throw new Error(`OpenAI retornou resposta sem texto. status=${reason}`)
    }

    const incomplete = data.status === 'incomplete' || Boolean(data.incomplete_details)
    return {
      text,
      provider: this.name,
      model: this.model,
      finishReason: incomplete
        ? data.incomplete_details?.reason || 'incomplete'
        : data.status || 'completed',
      incomplete
    }
  }
}
