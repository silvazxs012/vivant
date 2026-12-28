import type { ToolRegistry, ToolDefinition } from './registry.js'

export interface TeamMessage {
  id: number
  agentId: string
  content: string
  createdAt: number
}

export class TeamMessageBus {
  private messages: TeamMessage[] = []
  private sequence = 0

  publish(agentId: string, content: string): TeamMessage {
    const message: TeamMessage = {
      id: ++this.sequence,
      agentId,
      content: content.trim().slice(0, 900),
      createdAt: Date.now()
    }

    this.messages.push(message)

    if (this.messages.length > 30) {
      this.messages = this.messages.slice(-30)
    }

    return message
  }

  read(agentId: string, limit = 6): TeamMessage[] {
    return this.messages
      .filter(message => message.agentId !== agentId)
      .slice(-Math.max(1, Math.min(6, limit)))
      .map(message => ({ ...message }))
  }

  get size(): number {
    return this.messages.length
  }
}

function isPublishInput(
  input: unknown
): input is Record<string, unknown> {
  if (typeof input !== 'object' || input === null ||
      Array.isArray(input)) return false

  const value = input as Record<string, unknown>

  return Object.keys(value).length === 1 &&
    typeof value.message === 'string' &&
    value.message.trim().length > 0 &&
    value.message.length <= 900
}

function isReadInput(
  input: unknown
): input is Record<string, unknown> {
  return typeof input === 'object' &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).length === 0
}

export function registerTeamTools(
  registry: ToolRegistry,
  bus: TeamMessageBus,
  onMessage?: (agentId: string, content: string) => void
): void {
  const agents = [
    'programming',
    'research',
    'communication',
    'reasoning',
    'audit',
    'synthesis'
  ]

  for (const agentId of agents) {
    const publish: ToolDefinition = {
      name: `team.publish.${agentId}`,
      description:
        'Compartilha uma descoberta, decisão ou informação útil com os outros agentes.',
      agents: [agentId],
      timeoutMs: 1000,
      validate: isPublishInput,
      execute: ({ message }) => {
        const content = (message as string).trim()
        const saved = bus.publish(agentId, content)
        onMessage?.(agentId, content)

        return {
          published: true,
          messageId: saved.id,
          message: 'Contribuição compartilhada com a equipe.'
        }
      }
    }

    const read: ToolDefinition = {
      name: `team.read.${agentId}`,
      description:
        'Consulta as descobertas compartilhadas pelos outros agentes durante esta execução.',
      agents: [agentId],
      timeoutMs: 1000,
      validate: isReadInput,
      execute: () => ({
        messages: bus.read(agentId),
        totalMessages: bus.size
      })
    }

    registry.register(publish)
    registry.register(read)
  }
}
