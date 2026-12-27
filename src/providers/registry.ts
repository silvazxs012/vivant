import type { AIProvider } from './types.js'
import { GeminiProvider } from './gemini.js'
import { OpenAICompatibleProvider } from './openai-compatible.js'

export function createProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env
): AIProvider | null {
  const provider = env.VIVANT_PROVIDER?.toLowerCase()

  if (provider === 'gemini') {
    const apiKey = env.GEMINI_API_KEY
    if (!apiKey) return null

    return new GeminiProvider(
      apiKey,
      env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
    )
  }

  if (provider === 'openai-compatible') {
    const apiKey = env.OPENAI_COMPATIBLE_API_KEY
    const baseUrl = env.OPENAI_COMPATIBLE_BASE_URL
    if (!apiKey || !baseUrl) return null

    return new OpenAICompatibleProvider(
      apiKey,
      baseUrl,
      env.OPENAI_COMPATIBLE_MODEL || 'default'
    )
  }

  return null
}

export function getProviderStatus(
  env: NodeJS.ProcessEnv = process.env
) {
  const selected = env.VIVANT_PROVIDER?.toLowerCase() || null

  return {
    selected,
    configured: createProviderFromEnv(env) !== null,
    supported: ['gemini', 'openai-compatible']
  }
}
