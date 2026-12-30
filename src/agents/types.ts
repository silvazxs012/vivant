import type { AIProvider, GenerateResult } from '../providers/types.js'
import type { ToolRegistry } from '../tools/registry.js'
import type { TaskComplexity } from '../intelligence/generation-config.js'

export interface AgentDefinition {
  id: string
  name: string
  description: string
  systemPrompt: string
}

export interface AgentExecution {
  agent: Pick<AgentDefinition, 'id' | 'name' | 'description'>
  result: GenerateResult
}

export interface AgentContext {
  provider: AIProvider
  signal?: AbortSignal
  message: string
  system?: string
  previousFindings?: string[]
  memoryContext?: string
  tools?: Pick<ToolRegistry, 'listForAgent' | 'execute'>
  disableCache?: boolean
  complexity?: TaskComplexity
}
