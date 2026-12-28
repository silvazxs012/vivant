export interface GenerateOptions {
  system?: string
  message: string
  temperature?: number
  maxTokens?: number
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
