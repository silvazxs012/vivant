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
      `${encodeURIComponent(this.model)}:generateContent` +
      `?key=${encodeURIComponent(this.apiKey)}`

    const response = await this.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
          ...(options.maxTokens ? { maxOutputTokens: options.maxTokens } : {})
        }
      }),
      signal: AbortSignal.timeout(60000)
    })

    const data = await response.json() as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> }
        finishReason?: string
      }>
      error?: { message?: string }
    }

    if (!response.ok) {
      throw new Error(data.error?.message || `Gemini HTTP ${response.status}`)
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
