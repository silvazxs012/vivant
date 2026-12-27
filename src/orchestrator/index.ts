import type { AIProvider } from '../providers/types.js'
import { getAgent } from '../agents/catalog.js'
import { executeAgent } from '../agents/execute.js'
import { selectAgents, classifyTask } from './router.js'

export interface OrchestrationResult {
  text: string
  provider: string
  model: string
  taskType: string
  agents: string[]
  executions: number
}

export async function runOrchestration(
  provider: AIProvider,
  message: string,
  system?: string
): Promise<OrchestrationResult> {
  const selectedAgents = selectAgents(message)
  const taskType = classifyTask(message)
  const findings: string[] = []

  let finalText = ''

  for (const id of selectedAgents) {
    const agent = getAgent(id)

    if (!agent) {
      throw new Error(`Agente não encontrado: ${id}`)
    }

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
    } else {
      findings.push(
        `AGENTE ${agent.name}:\n${execution.result.text}`
      )
    }
  }

  return {
    text: finalText,
    provider: provider.name,
    model: provider.model,
    taskType,
    agents: selectedAgents,
    executions: selectedAgents.length
  }
}
