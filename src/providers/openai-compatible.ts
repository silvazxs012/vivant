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
        max_tokens: options.maxTokens ?? 2048
      })
    })

    const data = await response.json() as {
      choices?: Array<{ message?: { content?: string } }>
      error?: { message?: string }
    }

    if (!response.ok) {
      throw new Error(
        data.error?.message || `API compatível HTTP ${response.status}`
      )
    }

    const text = data.choices?.[0]?.message?.content

    if (!text) throw new Error('O provedor retornou uma resposta vazia.')

    return { text, provider: this.name, model: this.model }
  }
}
