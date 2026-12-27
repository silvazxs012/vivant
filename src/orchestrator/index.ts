import type { AIProvider } from '../providers/types.js'
import { getAgent } from '../agents/catalog.js'
import { executeAgent } from '../agents/execute.js'
import { selectAgents, classifyTask } from './router.js'
import type { WorkspaceStore } from '../workspace/store.js'

export interface OrchestrationResult {
  text: string
  provider: string
  model: string
  taskType: string
  agents: string[]
  executions: number
  workspaceId: string | null
}

function resolveProvider(
  providers: AIProvider | AIProvider[],
  agentId: string
): AIProvider {
  if (!Array.isArray(providers)) return providers

  if (!providers.length) {
    throw new Error('Nenhum provedor disponível.')
  }

  const priorities: Record<string, string[]> = {
    programming: ['deepseek', 'qwen', 'gemini'],
    research: ['gemini', 'deepseek', 'qwen'],
    communication: ['mistral', 'qwen', 'gemini'],
    reasoning: ['deepseek', 'gemini', 'qwen'],
    audit: ['gemini', 'deepseek', 'mistral'],
    synthesis: ['gemini', 'mistral', 'qwen']
  }

  const names = priorities[agentId] || []
  for (const name of names) {
    const match = providers.find(provider => provider.name === name)
    if (match) return match
  }

  return providers[0]
}

export async function runOrchestration(
  providers: AIProvider | AIProvider[],
  message: string,
  system?: string,
  workspace?: WorkspaceStore
): Promise<OrchestrationResult> {
  const selectedAgents = selectAgents(message)
  const taskType = classifyTask(message)
  const findings: string[] = []
  const workspaceId = workspace?.createWorkspace(message) || null

  if (workspaceId) {
    workspace.addMessage(workspaceId, 'user', message)
  }

  let finalText = ''
  let finalProvider = ''
  let finalModel = ''

  try {
    for (const id of selectedAgents) {
      const agent = getAgent(id)

      if (!agent) {
        throw new Error(`Agente não encontrado: ${id}`)
      }

      const provider = resolveProvider(providers, id)
      const taskId = workspaceId
        ? workspace!.createTask(workspaceId, id, agent.description)
        : null

      if (taskId) workspace!.updateTask(taskId, 'in_progress')

      try {
        const execution = await executeAgent(
          {
            provider,
            message: id === 'synthesis'
              ? `PEDIDO ORIGINAL:\n${message}\n\nRESULTADOS DOS AGENTES:\n${findings.join('\n\n')}`
              : message,
            system: id === 'synthesis' ? undefined : system,
            previousFindings: id === 'synthesis' ? undefined : findings
          },
          agent.id,
          agent.name,
          agent.systemPrompt
        )

        if (id === 'synthesis') {
          finalText = execution.result.text
          finalProvider = execution.result.provider
          finalModel = execution.result.model
        } else {
          findings.push(`AGENTE ${agent.name}:\n${execution.result.text}`)
        }

        if (workspaceId) {
          workspace!.addMessage(
            workspaceId,
            'agent',
            execution.result.text,
            id
          )
        }

        if (taskId) {
          workspace!.updateTask(
            taskId,
            'completed',
            execution.result.text
          )
        }
      } catch (error) {
        if (taskId) {
          workspace!.updateTask(
            taskId,
            'failed',
            null,
            error instanceof Error ? error.message : 'Erro desconhecido'
          )
        }
        throw error
      }
    }

    if (workspaceId) {
      workspace!.addMessage(workspaceId, 'assistant', finalText, 'synthesis')
      workspace!.addDecision(
        workspaceId,
        'Resposta final consolidada',
        `Síntese realizada por ${finalProvider}/${finalModel}.`
      )
      workspace!.completeWorkspace(workspaceId)
    }

    return {
      text: finalText,
      provider: finalProvider,
      model: finalModel,
      taskType,
      agents: selectedAgents,
      executions: selectedAgents.length,
      workspaceId
    }
  } catch (error) {
    if (workspaceId) workspace!.failWorkspace(workspaceId)
    throw error
  }
}
