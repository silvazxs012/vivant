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

    const contents = [
      ...(options.system
        ? [{ role: 'user', parts: [{ text: options.system }] }]
        : []),
      {
        role: 'user',
        parts: [{ text: options.message }]
      }
    ]

    const response = await this.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        generationConfig: {
          temperature: options.temperature ?? 0.7,
          maxOutputTokens: options.maxTokens ?? 2048
        }
      })
    })

    const data = await response.json() as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> }
      }>
      error?: { message?: string }
    }

    if (!response.ok) {
      throw new Error(data.error?.message || `Gemini HTTP ${response.status}`)
    }

    const text = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text ?? '')
      .join('')

    if (!text) throw new Error('Gemini retornou uma resposta vazia.')

    return { text, provider: this.name, model: this.model }
  }
}
