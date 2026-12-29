import { createRequire } from 'node:module'
import type { AIProvider, GenerateOptions, GenerateResult } from './types.js'

type PuterResponse = {
  message?: { content?: unknown }
  choices?: unknown
  output_text?: unknown
  content?: unknown
  output?: unknown
  usage?: unknown
  usageDetails?: unknown
  finish_reason?: unknown
  native_finish_reason?: unknown
  stopReason?: unknown
  [key: string]: unknown
}

type PuterClient = {
  ai: {
    chat(prompt: string, options: Record<string, unknown>): Promise<PuterResponse>
  }
}

type PuterSdk = {
  init(token: string): PuterClient
}

const require = createRequire(import.meta.url)

function createClient(token: string): PuterClient {
  const sdk = require('@heyputer/puter.js/src/init.cjs') as PuterSdk
  return sdk.init(token)
}

function extractText(value: unknown): string {
  if (typeof value === 'string') return value.trim()

  if (Array.isArray(value)) {
    return value.map(extractText).filter(Boolean).join('\n').trim()
  }

  if (typeof value !== 'object' || value === null) return ''

  const obj = value as Record<string, unknown>

  for (const key of ['text', 'output_text', 'content']) {
    const result = extractText(obj[key])
    if (result) return result
  }

  if (obj.message !== undefined) {
    const result = extractText(obj.message)
    if (result) return result
  }

  if (Array.isArray(obj.choices)) {
    const result = extractText(obj.choices)
    if (result) return result
  }

  if (Array.isArray(obj.output)) {
    const result = extractText(obj.output)
    if (result) return result
  }

  return ''
}

function safeSummary(value: unknown): string {
  if (value === undefined) return 'ausente'
  if (value === null) return 'null'

  try {
    const serialized = JSON.stringify(value)
    return serialized?.slice(0, 1200) ?? String(typeof value)
  } catch {
    return `tipo=${typeof value}`
  }
}

function responseDiagnostics(value: unknown): string {
  if (typeof value !== 'object' || value === null) {
    return `tipo=${value === null ? 'null' : typeof value}`
  }

  const obj = value as Record<string, unknown>
  const message = obj.message
  const content =
    typeof message === 'object' && message !== null
      ? (message as Record<string, unknown>).content
      : undefined

  return [
    `campos=${Object.keys(obj).join(',') || 'nenhum'}`,
    `message=${message === undefined ? 'ausente' : typeof message}`,
    `message.content=${content === null ? 'null' : typeof content}`,
    `choices=${Array.isArray(obj.choices) ? obj.choices.length : 'ausente'}`,
    `finish_reason=${safeSummary(obj.finish_reason)}`,
    `native_finish_reason=${safeSummary(obj.native_finish_reason)}`,
    `stopReason=${safeSummary(obj.stopReason)}`,
    `usage=${safeSummary(obj.usage)}`,
    `usageDetails=${safeSummary(obj.usageDetails)}`,
  ].join('; ')
}

export class PuterProvider implements AIProvider {
  readonly name = 'muse-puter'
  readonly model: string
  private readonly client: PuterClient
  private readonly timeoutMs: number

  constructor(
    token: string,
    model = 'meta/muse-glimmer-1.5',
    timeoutMs = 45000,
  ) {
    if (!token?.trim()) {
      throw new Error('PUTER_AUTH_TOKEN não configurado.')
    }

    this.model = model
    this.timeoutMs = timeoutMs
    this.client = createClient(token)
  }

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const prompt = options.system?.trim()
      ? `${options.system.trim()}\n\n${options.message}`
      : options.message

    const maxTokens =
      Number.isFinite(options.maxTokens) && (options.maxTokens ?? 0) > 0
        ? Math.floor(options.maxTokens!)
        : 256

    const requestOptions: Record<string, unknown> = {
      model: this.model,
      stream: false,
      max_tokens: maxTokens,
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(this.timeoutMs)]) : AbortSignal.timeout(this.timeoutMs),
    }

    if (options.temperature !== undefined) {
      requestOptions.temperature = options.temperature
    }

    const response = await this.client.ai.chat(prompt, requestOptions)
    const text = extractText(response)

    if (!text) {
      throw new Error(
        `Muse via Puter retornou conteúdo vazio. ${responseDiagnostics(response)}`,
      )
    }

    return {
      text,
      provider: this.name,
      model: this.model,
    }
  }
}
