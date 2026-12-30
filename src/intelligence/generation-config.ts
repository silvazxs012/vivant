export type TaskComplexity = 'simple' | 'intermediate' | 'complex'
export type ReasoningEffort = 'low' | 'medium' | 'high'
export type ResponseFormat = 'text' | 'json'

export interface AdaptiveGenerationConfig {
  temperature: number
  topP: number
  stop?: string[]
  seed?: number
  maxTokens: number
  presencePenalty: number
  frequencyPenalty: number
  reasoningEffort?: ReasoningEffort
  responseFormat: ResponseFormat
  maxToolCalls: number
  timeoutMs: number
}

interface AgentProfile {
  temperature: number
  topP?: number
  maxTokens: number
  presencePenalty?: number
  frequencyPenalty?: number
  reasoningEffort?: ReasoningEffort
  maxToolCalls?: number
}

const PROFILES: Record<string, AgentProfile> = {
  reasoning: { temperature: 0.2, maxTokens: 3000, reasoningEffort: 'high', maxToolCalls: 5 },
  research: { temperature: 0.2, maxTokens: 3500, presencePenalty: 0.1, frequencyPenalty: 0.1, maxToolCalls: 6 },
  programming: { temperature: 0.1, maxTokens: 4500, reasoningEffort: 'high', maxToolCalls: 7 },
  communication: { temperature: 0.7, maxTokens: 5000, presencePenalty: 0.2, frequencyPenalty: 0.2, maxToolCalls: 4 },
  media: { temperature: 0.5, maxTokens: 3500, maxToolCalls: 5 },
  audit: { temperature: 0.1, maxTokens: 2500, reasoningEffort: 'high', maxToolCalls: 5 },
  synthesis: { temperature: 0.3, maxTokens: 8192, presencePenalty: 0, frequencyPenalty: 0.1, maxToolCalls: 3 }
}

const COMPLEXITY_MULTIPLIER: Record<TaskComplexity, number> = {
  simple: 0.75,
  intermediate: 1,
  complex: 1.25
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

export function getAdaptiveGenerationConfig(
  agentId: string,
  complexity: TaskComplexity = 'intermediate',
  env: NodeJS.ProcessEnv = process.env
): AdaptiveGenerationConfig {
  const profile = PROFILES[agentId] || { temperature: 0.3, maxTokens: 3000, maxToolCalls: 4 }
  const safeComplexity: TaskComplexity = isTaskComplexity(complexity) ? complexity : 'intermediate'
  const multiplier = COMPLEXITY_MULTIPLIER[safeComplexity]
  const configuredMax = Number(env.VIVANT_MAX_OUTPUT_TOKENS)
  const maxTokens = boundedInteger(
    Number.isFinite(configuredMax) && configuredMax > 0
      ? Math.min(profile.maxTokens, configuredMax)
      : Math.round(profile.maxTokens * multiplier),
    profile.maxTokens,
    256,
    16384
  )
  const timeoutMs = boundedInteger(Number(env.VIVANT_AGENT_TIMEOUT_MS), 60000, 5000, 180000)
  const defaultToolCalls = profile.maxToolCalls ?? 5
  const configuredToolCalls = Number(env.VIVANT_MAX_TOOL_CALLS)
  const maxToolCalls = Number.isFinite(configuredToolCalls) && configuredToolCalls > 0
    ? Math.min(defaultToolCalls, boundedInteger(configuredToolCalls, defaultToolCalls, 1, 12))
    : defaultToolCalls

  const temperatureDelta: Record<TaskComplexity, number> = { simple: -0.05, intermediate: 0, complex: 0.05 }
  const temperature = Math.round(Math.min(1, Math.max(0, profile.temperature + temperatureDelta[safeComplexity])) * 100) / 100
  const topP = Math.min(1, Math.max(0.1, (profile.topP ?? 1) - (safeComplexity === 'complex' ? 0.05 : safeComplexity === 'simple' ? 0.02 : 0)))
  const configuredSeed = env.VIVANT_GENERATION_SEED
  const parsedSeed = configuredSeed === undefined || configuredSeed.trim() === '' ? NaN : Number(configuredSeed)
  const seed = Number.isInteger(parsedSeed) && parsedSeed >= 0 && parsedSeed <= 2147483647 ? parsedSeed : undefined
  const stopInput = env.VIVANT_STOP_SEQUENCES || ''
  const stop = /[\r\n]/.test(stopInput) ? [] : stopInput.split(',').map(value => value.trim()).filter(value => value.length > 0 && value.length <= 64).slice(0, 4)

  return {
    temperature,
    topP,
    ...(stop.length ? { stop } : {}),
    ...(seed !== undefined ? { seed } : {}),
    maxTokens,
    presencePenalty: profile.presencePenalty ?? 0,
    frequencyPenalty: profile.frequencyPenalty ?? 0,
    ...(profile.reasoningEffort ? {
      reasoningEffort: safeComplexity === 'complex' ? 'high' : safeComplexity === 'intermediate' ? 'medium' : 'low'
    } : {}),
    responseFormat: 'text',
    maxToolCalls,
    timeoutMs
  }
}

export function listAdaptiveGenerationProfiles() {
  return Object.keys(PROFILES).map(agentId => ({
    agentId,
    simple: getAdaptiveGenerationConfig(agentId, 'simple'),
    intermediate: getAdaptiveGenerationConfig(agentId, 'intermediate'),
    complex: getAdaptiveGenerationConfig(agentId, 'complex')
  }))
}

export function isTaskComplexity(value: unknown): value is TaskComplexity {
  return value === 'simple' || value === 'intermediate' || value === 'complex'
}
