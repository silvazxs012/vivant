import type { AIProvider } from '../providers/types.js'
import { getAgent } from '../agents/catalog.js'
import { executeAgent } from '../agents/execute.js'
import { skillManager } from '../skills/manager.js'
import { ToolRegistry, createWorkspaceToolRegistry } from '../tools/registry.js'
import type { WorkspaceStore } from '../workspace/store.js'
import {
  buildExecutionPlan,
  type PlannedTask
} from './planner.js'

const MAX_PARALLEL_TASKS = 3

export interface MemoryRetrieverLike {
  retrieve(
    query: string,
    options: {
      agentId: string
      workspaceId?: string
    }
  ): {
    context: string
  }
}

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
  agentId: string,
  avoid: Set<string> = new Set()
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
    audit: ['gemini', 'deepseek', 'mistral', 'qwen'],
    synthesis: ['gemini', 'mistral', 'qwen', 'deepseek']
  }

  const candidates = priorities[agentId] || []

  for (const name of candidates) {
    const match = providers.find(
      provider => provider.name === name && !avoid.has(provider.name)
    )
    if (match) return match
  }

  return providers.find(provider => !avoid.has(provider.name)) || providers[0]
}

function validatePlan(tasks: PlannedTask[]): void {
  const keys = new Set<string>()

  for (const task of tasks) {
    if (!task.key || keys.has(task.key)) {
      throw new Error(`Tarefa inválida ou duplicada: ${task.key}`)
    }

    if (!getAgent(task.agentId)) {
      throw new Error(`Agente inexistente: ${task.agentId}`)
    }

    if (!Array.isArray(task.dependsOn)) {
      throw new Error(`Dependências inválidas: ${task.key}`)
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
  workspace?: WorkspaceStore,
  memoryRetriever?: MemoryRetrieverLike
): Promise<OrchestrationResult> {
  const plan = buildExecutionPlan(message)
  validatePlan(plan.tasks)

  const outputs = new Map<string, string>()
  const usedProviders = new Map<string, string>()
  const usedModels = new Map<string, string>()
  const workspaceId = workspace?.createWorkspace(message) || null
  const toolRegistry = workspace && workspaceId
    ? createWorkspaceToolRegistry(workspace, workspaceId)
    : new ToolRegistry()
  const taskIds = new Map<string, string>()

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

    for (const task of plan.tasks) {
      taskIds.set(
        task.key,
        workspace!.createTask(
          workspaceId,
          task.agentId,
          task.description
        )
      )
    }
  }

  try {
    const pending = new Set(plan.tasks.map(task => task.key))

    async function executeTask(task: PlannedTask): Promise<void> {
      const agent = getAgent(task.agentId)

      if (!agent) {
        throw new Error(`Agente não encontrado: ${task.agentId}`)
      }

      for (const dependency of task.dependsOn) {
        if (!outputs.has(dependency)) {
          throw new Error(
            `Dependência ainda não concluída: ${dependency}`
          )
        }
      }

      const taskId = taskIds.get(task.key)

      if (taskId) {
        workspace!.updateTask(taskId, 'in_progress')
      }

      try {
        const dependencyResults = task.dependsOn.map(key => {
          const dependency = plan.tasks.find(item => item.key === key)
          return `${dependency?.agentId || key}:\n${outputs.get(key) || ''}`
        })

        const avoidProviders = task.agentId === 'audit'
          ? new Set(
              plan.tasks
                .filter(item => item.agentId !== 'audit' && item.agentId !== 'synthesis')
                .map(item => usedProviders.get(item.key))
                .filter((name): name is string => Boolean(name))
            )
          : new Set<string>()

        const provider = resolveProvider(
          providers,
          task.agentId,
          avoidProviders
        )

        const skillInstructions =
          await skillManager.getInstructionsForAgent(task.agentId)

        const memoryContext = memoryRetriever?.retrieve(message, {
          agentId: task.agentId,
          ...(workspaceId ? { workspaceId } : {})
        }).context

        const execution = await executeAgent(
          {
            provider,
            message,
            system: task.agentId === 'synthesis' ? undefined : system,
            previousFindings: dependencyResults,
            memoryContext,
            tools: toolRegistry
          },
          agent.id,
          agent.name,
          [
            agent.systemPrompt,
            skillInstructions
              ? `\n\nINSTRUÇÕES COMPLEMENTARES DAS SKILLS:\n${skillInstructions}`
              : ''
          ].join('\n')
        )

        outputs.set(task.key, execution.result.text)
        usedProviders.set(task.key, execution.result.provider)
        usedModels.set(task.key, execution.result.model)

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

    while (pending.size > 0) {
      const ready = plan.tasks.filter(task =>
        pending.has(task.key) &&
        task.dependsOn.every(dependency => outputs.has(dependency))
      )

      if (!ready.length) {
        throw new Error(
          'Task Graph bloqueado: dependência circular ou tarefa impossível de executar.'
        )
      }

      for (
        let offset = 0;
        offset < ready.length;
        offset += MAX_PARALLEL_TASKS
      ) {
        const batch = ready.slice(
          offset,
          offset + MAX_PARALLEL_TASKS
        )

        const settled = await Promise.allSettled(
          batch.map(task => executeTask(task))
        )

        const failure = settled.find(
          result => result.status === 'rejected'
        )

        for (let index = 0; index < batch.length; index++) {
          if (settled[index].status === 'fulfilled') {
            pending.delete(batch[index].key)
          }
        }

        if (failure?.status === 'rejected') {
          throw failure.reason
        }
      }
    }

    const synthesis = plan.tasks.find(
      task => task.agentId === 'synthesis'
    )

    const finalText = synthesis
      ? outputs.get(synthesis.key) || ''
      : ''

    const finalProvider = synthesis
      ? usedProviders.get(synthesis.key) || ''
      : ''

    const synthesisModel = synthesis
      ? usedModels.get(synthesis.key) || ''
      : ''

    if (workspaceId) {
      workspace!.addMessage(
        workspaceId,
        'assistant',
        finalText,
        'synthesis'
      )

      workspace!.addDecision(
        workspaceId,
        'Execução paralela concluída e resultados consolidados',
        `${plan.reasoning} Limite de concorrência: ${MAX_PARALLEL_TASKS}. Auditoria executada após os especialistas.`
      )

      workspace!.completeWorkspace(workspaceId)
    }

    return {
      text: finalText,
      provider: finalProvider,
      model: synthesisModel,
      taskType: plan.taskType,
      complexity: plan.complexity,
      agents: [...new Set(plan.tasks.map(task => task.agentId))],
      executions: outputs.size,
      workspaceId,
      plan: plan.tasks
    }
  } catch (error) {
    if (workspaceId) {
      workspace!.failWorkspace(workspaceId)
    }
    throw error
  }
}
