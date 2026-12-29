import { calculateExpression, isMathInput } from './math.js'
import type { WorkspaceStore } from '../workspace/store.js'
import { createTavilySearchTool } from './web-search.js'

export interface ToolDefinition {
  name: string
  description: string
  agents: string[]
  timeoutMs: number
  validate(input: unknown): input is Record<string, unknown>
  execute(input: Record<string, unknown>, signal?: AbortSignal): unknown | Promise<unknown>
}

export interface ToolAuditRecord {
  agentId: string
  toolName: string
  status: 'success' | 'failed'
  durationMs: number
  error: string | null
}

const ALLOWED_AGENTS = [
  'reasoning', 'research', 'programming',
  'communication', 'audit', 'synthesis', 'media'
]
const MAX_OUTPUT_BYTES = 8192
const MAX_TIMEOUT_MS = 720000

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' &&
    value !== null && !Array.isArray(value)
}

function validText(input: unknown): input is Record<string, unknown> {
  return isObject(input) &&
    Object.keys(input).length === 1 &&
    typeof input.text === 'string' &&
    input.text.length <= 20000
}

function validTimeInput(input: unknown): input is Record<string, unknown> {
  if (!isObject(input)) return false

  const keys = Object.keys(input)
  if (keys.some(key => key !== 'timezone')) return false
  if (keys.length === 0) return true

  if (typeof input.timezone !== 'string' ||
      input.timezone.length > 100) return false

  try {
    new Intl.DateTimeFormat('en-US', {
      timeZone: input.timezone
    })
    return true
  } catch {
    return false
  }
}

export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>()

  constructor(
    private readonly audit?: (record: ToolAuditRecord) => void
  ) {
    this.register({
      name: 'text.analyze',
      description: 'Calcula estatísticas básicas de um texto.',
      agents: ALLOWED_AGENTS,
      timeoutMs: 2000,
      validate: validText,
      execute: ({ text }) => {
        const value = text as string
        const trimmed = value.trim()
        return {
          characters: value.length,
          words: trimmed ? trimmed.split(/\s+/u).length : 0,
          lines: value ? value.split(/\r\n|\r|\n/u).length : 0
        }
      }
    })

    this.register({
      name: 'time.current',
      description: 'Retorna data e hora atuais em UTC ou fuso horário IANA.',
      agents: ALLOWED_AGENTS,
      timeoutMs: 2000,
      validate: validTimeInput,
      execute: ({ timezone }) => {
        const now = new Date()
        const zone = typeof timezone === 'string'
          ? timezone : 'UTC'

        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23'
        }).formatToParts(now)

        const values = Object.fromEntries(
          parts.map(part => [part.type, part.value])
        )

        return {
          iso: now.toISOString(),
          timezone: zone,
          local: `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}:${values.second}`,
          timestamp: now.getTime()
        }
      }
    })

    this.register({
      name: 'math.calculate',
      description: 'Calcula expressões matemáticas básicas com segurança.',
      agents: ALLOWED_AGENTS,
      timeoutMs: 2000,
      validate: isMathInput,
      execute: ({ expression }) => ({
        expression,
        result: calculateExpression(expression as string)
      })
    })

    this.register(createTavilySearchTool(process.env.TAVILY_API_KEY))
  }

  register(tool: ToolDefinition): void {
    if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/u.test(tool.name))
      throw new Error('Nome de ferramenta inválido.')
    if (this.tools.has(tool.name))
      throw new Error('Ferramenta duplicada.')
    if (!Array.isArray(tool.agents) || !tool.agents.length ||
        tool.agents.some(agent => !ALLOWED_AGENTS.includes(agent)))
      throw new Error('Permissões de agentes inválidas.')
    if (!Number.isInteger(tool.timeoutMs) ||
        tool.timeoutMs < 1 || tool.timeoutMs > MAX_TIMEOUT_MS)
      throw new Error('Timeout fora do limite permitido.')
    this.tools.set(tool.name, tool)
  }

  listForAgent(agentId: string) {
    return [...this.tools.values()]
      .filter(tool => tool.agents.includes(agentId))
      .map(({ name, description, timeoutMs }) =>
        ({ name, description, timeoutMs }))
  }

  async execute(agentId: string, name: string, input: unknown, signal?: AbortSignal) {
    const started = Date.now()

    const auditFailure = (message: string): never => {
      this.audit?.({
        agentId: agentId.slice(0, 120),
        toolName: name.slice(0, 120),
        status: 'failed',
        durationMs: Math.max(0, Date.now() - started),
        error: message.slice(0, 300)
      })
      throw new Error(message)
    }

    const tool = this.tools.get(name)
    if (!tool) return auditFailure('Ferramenta não encontrada.')
    if (!tool.agents.includes(agentId))
      return auditFailure('Agente sem permissão para esta ferramenta.')
    if (!tool.validate(input))
      return auditFailure('Argumentos inválidos.')
    if (signal?.aborted)
      return auditFailure('Execução cancelada pelo usuário.')

    let timer: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()
    const forwardAbort = () => controller.abort(
      signal?.reason ?? new Error('Execução cancelada pelo usuário.')
    )
    let rejectCancellation: (() => void) | undefined

    try {
      signal?.addEventListener('abort', forwardAbort, { once: true })
      if (signal?.aborted) forwardAbort()

      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('Tempo limite excedido.')
          controller.abort(error)
          reject(error)
        }, tool.timeoutMs)
      })
      const cancelled = new Promise<never>((_, reject) => {
        if (!signal) return
        rejectCancellation = () => {
          const error = signal.reason instanceof Error
            ? signal.reason
            : new Error('Execução cancelada pelo usuário.')
          controller.abort(error)
          reject(error)
        }
        signal.addEventListener('abort', rejectCancellation, { once: true })
        if (signal.aborted) rejectCancellation()
      })
      const output = await Promise.race([
        Promise.resolve().then(() => tool.execute(input, controller.signal)),
        timeout,
        cancelled
      ])

      if (signal?.aborted) {
        throw signal.reason instanceof Error
          ? signal.reason
          : new Error('Execução cancelada pelo usuário.')
      }

      const serialized = JSON.stringify(output ?? null)
      if (Buffer.byteLength(serialized, 'utf8') > MAX_OUTPUT_BYTES)
        throw new Error('Resultado excede o limite permitido.')

      const durationMs = Date.now() - started
      this.audit?.({
        agentId, toolName: name, status: 'success',
        durationMs, error: null
      })
      return { tool: name, output: output ?? null, durationMs }
    } catch (error) {
      const durationMs = Date.now() - started
      const message = error instanceof Error
        ? error.message.slice(0, 300) : 'Erro desconhecido'
      this.audit?.({
        agentId, toolName: name, status: 'failed',
        durationMs, error: message
      })
      throw error
    } finally {
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', forwardAbort)
      if (rejectCancellation) {
        signal?.removeEventListener('abort', rejectCancellation)
      }
    }
  }
}

export function createWorkspaceToolRegistry(
  workspace: Pick<WorkspaceStore, 'addToolCall'>,
  workspaceId: string
): ToolRegistry {
  return new ToolRegistry(record => {
    workspace.addToolCall(
      workspaceId, record.agentId, record.toolName,
      record.status, record.durationMs, record.error
    )
  })
}
