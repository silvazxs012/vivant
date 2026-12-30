export interface GenerateOptions {
  system?: string
  message: string
  temperature?: number
  topP?: number
  maxTokens?: number
  presencePenalty?: number
  frequencyPenalty?: number
  stop?: string[]
  seed?: number
  responseFormat?: 'text' | 'json'
  reasoningEffort?: 'low' | 'medium' | 'high'
  timeoutMs?: number
  cacheable?: boolean
  signal?: AbortSignal
}

export interface GenerateResult {
  text: string
  provider: string
  model: string
  finishReason?: string
  incomplete?: boolean
}

export interface AIProvider {
  name: string
  model: string
  generate(options: GenerateOptions): Promise<GenerateResult>
}

export type FetchFunction = typeof fetch
