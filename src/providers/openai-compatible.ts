import type {
  AIProvider,
  FetchFunction,
  GenerateOptions,
  GenerateResult
} from './types.js'

export class OpenAICompatibleProvider implements AIProvider {
  constructor(
    private apiKey: string,
    private baseUrl: string,
    public model: string,
    private request: FetchFunction = fetch,
    public name = 'openai-compatible'
  ) {}

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const endpoint = `${this.baseUrl.replace(/\/+$/, '')}/chat/completions`

    const messages = [
      ...(options.system
        ? [{ role: 'system', content: options.system }]
        : []),
      { role: 'user', content: options.message }
    ]

    const timeoutMs = Number.isInteger(options.timeoutMs) && (options.timeoutMs || 0) >= 1000
      ? Math.min(options.timeoutMs || 60000, 180000)
      : 60000
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)

    const response = await this.request(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        temperature: options.temperature ?? 0.7,
        ...(options.topP !== undefined ? { top_p: options.topP } : {}),
        ...(options.presencePenalty !== undefined ? { presence_penalty: options.presencePenalty } : {}),
        ...(options.frequencyPenalty !== undefined ? { frequency_penalty: options.frequencyPenalty } : {}),
        ...(options.stop?.length ? { stop: options.stop } : {}),
        ...(options.seed !== undefined ? { seed: options.seed } : {}),
        ...(options.responseFormat === 'json' ? { response_format: { type: 'json_object' } } : {}),
        ...(options.maxTokens
          ? { max_tokens: options.maxTokens }
          : {})
      }),
      signal
    })

    const responseText = await response.text()
    let data: {
      choices?: Array<{
        message?: {
          content?: string | Array<string | { text?: string }>
        }
        finish_reason?: string
      }>
      error?: { message?: string }
    } = {}

    try {
      data = responseText
        ? JSON.parse(responseText) as typeof data
        : {}
    } catch {
      if (!response.ok) {
        throw new Error(`API compatível HTTP ${response.status}: resposta não JSON`)
      }
      throw new Error('O provedor retornou uma resposta JSON inválida.')
    }

    if (!response.ok) {
      const detail = typeof data.error?.message === 'string'
        ? data.error.message.slice(0, 300)
        : ''
      throw new Error(
        detail || `API compatível HTTP ${response.status}`
      )
    }

    const choice = data.choices?.[0]
    const content = choice?.message?.content
    const text = typeof content === 'string'
      ? content.trim()
      : Array.isArray(content)
        ? content.map(part => {
            if (typeof part === 'string') return part
            return typeof part.text === 'string' ? part.text : ''
          }).join('').trim()
        : ''

    if (!text) {
      throw new Error(
        `O provedor retornou resposta sem texto. finish_reason=${String(choice?.finish_reason ?? 'ausente')}`
      )
    }

    const finishReason = choice?.finish_reason ?? 'UNKNOWN'

    return {
      text,
      provider: this.name,
      model: this.model,
      finishReason,
      incomplete: finishReason === 'length'
    }
  }
}
