import { createHash } from 'node:crypto'
import type { GenerateOptions, GenerateResult } from '../providers/types.js'

interface CacheEntry {
  result: GenerateResult
  expiresAt: number
}

export class GenerationCache {
  private readonly entries = new Map<string, CacheEntry>()

  constructor(
    private readonly ttlMs = 30000,
    private readonly maxEntries = 100,
    private readonly now: () => number = Date.now
  ) {
    if (!Number.isInteger(ttlMs) || ttlMs < 1000 || ttlMs > 300000) {
      throw new Error('TTL de cache inválido.')
    }
    if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 1000) {
      throw new Error('Limite de cache inválido.')
    }
  }

  key(provider: string, model: string, options: GenerateOptions): string {
    const material = JSON.stringify({
      provider,
      model,
      system: options.system || '',
      message: options.message,
      temperature: options.temperature,
      topP: options.topP,
      maxTokens: options.maxTokens,
      presencePenalty: options.presencePenalty,
      frequencyPenalty: options.frequencyPenalty,
      stop: options.stop,
      seed: options.seed,
      responseFormat: options.responseFormat,
      reasoningEffort: options.reasoningEffort
    })
    return createHash('sha256').update(material).digest('hex')
  }

  get(provider: string, model: string, options: GenerateOptions): GenerateResult | null {
    if (options.cacheable !== true) return null
    const key = this.key(provider, model, options)
    const entry = this.entries.get(key)
    if (!entry) return null
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key)
      return null
    }
    // Refresh insertion order to provide a small LRU policy.
    this.entries.delete(key)
    this.entries.set(key, entry)
    return { ...entry.result }
  }

  set(provider: string, model: string, options: GenerateOptions, result: GenerateResult): void {
    if (options.cacheable !== true || result.incomplete || !result.text.trim()) return
    const key = this.key(provider, model, options)
    this.entries.delete(key)
    this.entries.set(key, {
      result: { ...result },
      expiresAt: this.now() + this.ttlMs
    })
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }
}

let cache: GenerationCache | undefined

export function getGenerationCache(): GenerationCache {
  cache ??= new GenerationCache()
  return cache
}
