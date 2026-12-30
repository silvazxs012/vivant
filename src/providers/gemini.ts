import type {
  AIProvider,
  FetchFunction,
  GenerateOptions,
  GenerateResult
} from './types.js'

export class GeminiProvider implements AIProvider {
  name = 'gemini'

  constructor(
    private apiKey: string,
    public model: string,
    private request: FetchFunction = fetch
  ) {}

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/` +
      `${encodeURIComponent(this.model)}:generateContent`

    const timeoutMs = Number.isInteger(options.timeoutMs) && (options.timeoutMs || 0) >= 1000
      ? Math.min(options.timeoutMs || 60000, 180000)
      : 60000
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)

    const response = await this.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        ...(options.system
          ? { systemInstruction: { parts: [{ text: options.system }] } }
          : {}),
        contents: [{
          role: 'user',
          parts: [{ text: options.message }]
        }],
        generationConfig: {
          temperature: options.temperature ?? 0.7,
          ...(options.topP !== undefined ? { topP: options.topP } : {}),
          ...(options.presencePenalty !== undefined ? { presencePenalty: options.presencePenalty } : {}),
          ...(options.frequencyPenalty !== undefined ? { frequencyPenalty: options.frequencyPenalty } : {}),
          ...(options.stop?.length ? { stopSequences: options.stop } : {}),
          ...(options.seed !== undefined ? { seed: options.seed } : {}),
          ...(options.responseFormat === 'json' ? { responseMimeType: 'application/json' } : {}),
          ...(options.maxTokens ? { maxOutputTokens: options.maxTokens } : {})
        }
      }),
      signal
    })

    const responseText = await response.text()
    let data: {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> }
        finishReason?: string
      }>
      error?: { message?: string }
    } = {}

    try {
      data = responseText
        ? JSON.parse(responseText) as typeof data
        : {}
    } catch {
      if (!response.ok) {
        throw new Error(
          `Gemini HTTP ${response.status}: resposta não JSON`
        )
      }
      throw new Error('Gemini retornou uma resposta JSON inválida.')
    }

    if (!response.ok) {
      const detail = typeof data.error?.message === 'string'
        ? data.error.message.slice(0, 300)
        : ''
      throw new Error(detail || `Gemini HTTP ${response.status}`)
    }

    const candidate = data.candidates?.[0]
    const text = candidate?.content?.parts
      ?.map(part => part.text ?? '')
      .join('')
      .trim() ?? ''

    if (!text) throw new Error('Gemini retornou uma resposta vazia.')

    const finishReason = candidate?.finishReason ?? 'UNKNOWN'

    return {
      text,
      provider: this.name,
      model: this.model,
      finishReason,
      incomplete: finishReason === 'MAX_TOKENS'
    }
  }
}
