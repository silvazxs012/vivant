import type { AIProvider } from './types.js'
import { GeminiProvider } from './gemini.js'
import { OpenAICompatibleProvider } from './openai-compatible.js'

type ProviderConfig = {
  name: string
  key: string
  baseUrl: string
  model: string
}

function createCompatible(
  config: ProviderConfig
): AIProvider | null {
  if (!config.key || !config.model) return null

  return new OpenAICompatibleProvider(
    config.key,
    config.baseUrl,
    config.model,
    fetch,
    config.name
  )
}

export function createProvidersFromEnv(
  env: NodeJS.ProcessEnv = process.env
): AIProvider[] {
  const providers: AIProvider[] = []

  if (env.GEMINI_API_KEY) {
    providers.push(new GeminiProvider(
      env.GEMINI_API_KEY,
      env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
    ))
  }

  const configs: ProviderConfig[] = [
    {
      name: 'deepseek',
      key: env.DEEPSEEK_API_KEY || '',
      baseUrl: env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
      model: env.DEEPSEEK_MODEL || ''
    },
    {
      name: 'qwen',
      key: env.QWEN_API_KEY || '',
      baseUrl: env.QWEN_BASE_URL ||
        'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      model: env.QWEN_MODEL || ''
    },
    {
      name: 'mistral',
      key: env.MISTRAL_API_KEY || '',
      baseUrl: env.MISTRAL_BASE_URL || 'https://api.mistral.ai/v1',
      model: env.MISTRAL_MODEL || ''
    },
    {
      name: 'openai-compatible',
      key: env.OPENAI_COMPATIBLE_API_KEY || '',
      baseUrl: env.OPENAI_COMPATIBLE_BASE_URL || '',
      model: env.OPENAI_COMPATIBLE_MODEL || ''
    }
  ]

  for (const config of configs) {
    const provider = createCompatible(config)
    if (provider) providers.push(provider)
  }

  const selected = env.VIVANT_PROVIDER?.toLowerCase()
  if (selected) {
    providers.sort((a, b) =>
      Number(b.name === selected) - Number(a.name === selected)
    )
  }

  return providers
}

export function createProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env
): AIProvider | null {
  const selected = env.VIVANT_PROVIDER?.toLowerCase()
  if (!selected) return null

  return createProvidersFromEnv(env)
    .find(provider => provider.name === selected) || null
}

export function getProviderStatus(
  env: NodeJS.ProcessEnv = process.env
) {
  const providers = createProvidersFromEnv(env)

  return {
    selected: env.VIVANT_PROVIDER?.toLowerCase() || null,
    configured: providers.length > 0,
    supported: ['gemini', 'deepseek', 'qwen', 'mistral', 'openai-compatible'],
    providers: providers.map(provider => ({
      name: provider.name,
      model: provider.model
    }))
  }
}
