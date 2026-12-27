import type { AIProvider, GenerateResult } from '../providers/types.js'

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
  message: string
  system?: string
  previousFindings?: string[]
  memoryContext?: string
}
