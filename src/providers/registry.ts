import type { AIProvider } from './types.js'
import { OpenAICompatibleProvider } from './openai-compatible.js'
import { ChatGPTProvider, isChatGPTUnlocked } from './chatgpt.js'
import { GeminiProvider } from './gemini.js'
import { PuterProvider } from './puter.js'
import { OpenAIResponsesProvider } from './openai-api.js'

type ProviderConfig = {
  name: 'groq' | 'openrouter'
  key: string
  baseUrl: string
  model: string
  freeTierConfirmed: boolean
}

function createCompatible(config: ProviderConfig): AIProvider | null {
  if (!config.key || !config.model || !config.freeTierConfirmed) {
    return null
  }

  if (
    config.name === 'openrouter' &&
    config.model !== 'openrouter/free' &&
    !config.model.endsWith(':free')
  ) {
    return null
  }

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
  const configs: ProviderConfig[] = [
    {
      name: 'groq',
      key: env.GROQ_API_KEY || '',
      baseUrl: env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
      model: env.GROQ_MODEL || '',
      freeTierConfirmed: env.GROQ_FREE_TIER_CONFIRMED === 'true'
    },
    {
      name: 'openrouter',
      key: env.OPENROUTER_API_KEY || '',
      baseUrl: env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
      model: env.OPENROUTER_MODEL || '',
      freeTierConfirmed: env.OPENROUTER_FREE_TIER_CONFIRMED === 'true'
    }
  ]

  const providers = configs
    .map(createCompatible)
    .filter((provider): provider is AIProvider => provider !== null)

  // Gemini text inference is opt-in: a key alone never enables a provider
  // whose quota or billing terms may differ between accounts.
  if (env.GEMINI_API_KEY && env.GEMINI_MODEL && env.GEMINI_FREE_TIER_CONFIRMED === 'true') {
    providers.push(new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL))
  }

  // OpenAI API billing is independent from ChatGPT subscriptions. Both switches are mandatory.
  if (
    env.OPENAI_TEXT_ENABLED === 'true' &&
    env.OPENAI_TEXT_BILLING_CONFIRMED === 'true' &&
    env.OPENAI_API_KEY?.trim() &&
    env.OPENAI_TEXT_MODEL?.trim()
  ) {
    providers.push(new OpenAIResponsesProvider(env.OPENAI_API_KEY, env.OPENAI_TEXT_MODEL))
  }

  if (isChatGPTUnlocked()) {
    providers.push(new ChatGPTProvider())
  }

  // Puter stays opt-in: both switches and an auth token are required.
  // This prevents accidental account-credit or paid usage on startup.
  if (
    env.PUTER_ENABLED === 'true' &&
    env.PUTER_FREE_TIER_CONFIRMED === 'true' &&
    env.PUTER_AUTH_TOKEN?.trim()
  ) {
    providers.push(new PuterProvider(
      env.PUTER_AUTH_TOKEN,
      env.PUTER_MODEL || 'meta/muse-glimmer-1.5'
    ))
  }

  const selected = env.VIVANT_PROVIDER?.toLowerCase()
  if (selected && providers.some(provider => provider.name === selected)) {
    // An explicit user choice wins, but only if that provider is configured.
    providers.sort((a, b) =>
      Number(b.name === selected) - Number(a.name === selected)
    )
  } else {
    // Keep the default registry order consistent with orchestration: ChatGPT
    // is primary, while Groq, Gemini and OpenRouter remain fallback providers.
    providers.sort((a, b) =>
      Number(b.name === 'chatgpt') - Number(a.name === 'chatgpt')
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

export function getProviderStatus(env: NodeJS.ProcessEnv = process.env) {
  const providers = createProvidersFromEnv(env)

  return {
    requested: env.VIVANT_PROVIDER?.toLowerCase() || null,
    selected: providers[0]?.name || null,
    configured: providers.length > 0,
    supported: ['groq', 'openrouter', 'gemini', 'chatgpt', 'openai-api', 'muse-puter'],
    providers: providers.map(provider => ({
      name: provider.name,
      model: provider.model
    }))
  }
}
