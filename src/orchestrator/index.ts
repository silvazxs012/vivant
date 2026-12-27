import type { AIProvider } from '../providers/types.js'
import { getAgent } from '../agents/catalog.js'
import { executeAgent } from '../agents/execute.js'
import type { WorkspaceStore } from '../workspace/store.js'
import {
  buildExecutionPlan,
  type PlannedTask
} from './planner.js'

export interface OrchestrationResult {
  text: string
  provider: string
  model: string
  taskType: string
  complexity: string
  agents: string[]
  executions: number
  workspaceId: string | null
  plan: PlannedTask[]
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

  for (const name of priorities[agentId] || []) {
    const match = providers.find(provider => provider.name === name)
    if (match) return match
  }

  return providers[0]
}

function validatePlan(tasks: PlannedTask[]): void {
  const keys = new Set<string>()

  for (const task of tasks) {
    if (keys.has(task.key)) {
      throw new Error(`Tarefa duplicada: ${task.key}`)
    }

    if (!getAgent(task.agentId)) {
      throw new Error(`Agente inexistente: ${task.agentId}`)
    }

    keys.add(task.key)
  }

  for (const task of tasks) {
    for (const dependency of task.dependsOn) {
      if (!keys.has(dependency)) {
        throw new Error(`Dependência inexistente: ${dependency}`)
      }

      if (dependency === task.key) {
        throw new Error(`Autodependência detectada: ${task.key}`)
      }

      const dependencyIndex = tasks.findIndex(
        item => item.key === dependency
      )

      const taskIndex = tasks.findIndex(
        item => item.key === task.key
      )

      if (dependencyIndex >= taskIndex) {
        throw new Error(`Ordem inválida na dependência: ${task.key}`)
      }
    }
  }
}

export async function runOrchestration(
  providers: AIProvider | AIProvider[],
  message: string,
  system?: string,
  workspace?: WorkspaceStore
): Promise<OrchestrationResult> {
  const plan = buildExecutionPlan(message)
  validatePlan(plan.tasks)

  const findings: string[] = []
  const outputs = new Map<string, string>()
  const workspaceId = workspace?.createWorkspace(message) || null

  if (workspaceId) {
    workspace!.addMessage(workspaceId, 'user', message)
    workspace!.savePlan(
      workspaceId,
      plan.complexity,
      plan,
      plan.reasoning
    )
    workspace!.addMessage(
      workspaceId,
      'planner',
      JSON.stringify(plan, null, 2)
    )
  }

  let finalText = ''
  let finalProvider = ''
  let finalModel = ''

  try {
    for (const task of plan.tasks) {
      for (const dependency of task.dependsOn) {
        if (!outputs.has(dependency)) {
          throw new Error(
            `Dependência ainda não concluída: ${dependency}`
          )
        }
      }

      const agent = getAgent(task.agentId)

      if (!agent) {
        throw new Error(`Agente não encontrado: ${task.agentId}`)
      }

      const provider = resolveProvider(providers, task.agentId)
      const taskId = workspaceId
        ? workspace!.createTask(
            workspaceId,
            task.agentId,
            task.description
          )
        : null

      if (taskId) workspace!.updateTask(taskId, 'in_progress')

      try {
        const dependencyResults = task.dependsOn
          .map(key => outputs.get(key))
          .filter((value): value is string => Boolean(value))

        const taskMessage = task.agentId === 'synthesis'
          ? `PEDIDO ORIGINAL:\n${message}\n\nRESULTADOS:\n${findings.join('\n\n')}`
          : message

        const execution = await executeAgent(
          {
            provider,
            message: taskMessage,
            system: task.agentId === 'synthesis' ? undefined : system,
            previousFindings: dependencyResults
          },
          agent.id,
          agent.name,
          agent.systemPrompt
        )

        outputs.set(task.key, execution.result.text)

        if (task.agentId === 'synthesis') {
          finalText = execution.result.text
          finalProvider = execution.result.provider
          finalModel = execution.result.model
        } else {
          findings.push(
            `AGENTE ${agent.name}:\n${execution.result.text}`
          )
        }

        if (workspaceId) {
          workspace!.addMessage(
            workspaceId,
            'agent',
            execution.result.text,
            task.agentId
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
        'Plano executado e resposta consolidada',
        plan.reasoning
      )
      workspace!.completeWorkspace(workspaceId)
    }

    return {
      text: finalText,
      provider: finalProvider,
      model: finalModel,
      taskType: plan.taskType,
      complexity: plan.complexity,
      agents: [...new Set(plan.tasks.map(task => task.agentId))],
      executions: plan.tasks.length,
      workspaceId,
      plan: plan.tasks
    }
  } catch (error) {
    if (workspaceId) workspace!.failWorkspace(workspaceId)
    throw error
  }
}
