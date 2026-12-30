export type ExecutionNodeStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'blocked'
  | 'cancelled'

export interface ExecutionNode {
  key: string
  dependsOn: string[]
  /** Nodes such as synthesis may continue with explicit failure notes. */
  allowFailedDependencies?: boolean
}

export interface ExecutionNodeResult<T> {
  key: string
  status: ExecutionNodeStatus
  attempts: number
  value?: T
  error?: unknown
}

export interface ExecutionProgress<T> {
  node: ExecutionNode
  status: ExecutionNodeStatus
  attempts: number
  value?: T
  error?: unknown
}

export interface ExecutionEngineOptions<T> {
  maxConcurrency?: number
  maxRetries?: number
  signal?: AbortSignal
  shouldRetry?: (error: unknown, attempt: number, node: ExecutionNode) => boolean
  onProgress?: (progress: ExecutionProgress<T>) => void
}

export interface ExecutionEngineResult<T> {
  results: Map<string, T>
  failures: Map<string, unknown>
  states: Map<string, ExecutionNodeResult<T>>
  completed: string[]
  failed: string[]
  blocked: string[]
  cancelled: string[]
}

const MAX_NODES = 64
const MAX_CONCURRENCY = 8
const MAX_RETRIES = 2

function abortError(signal?: AbortSignal): Error {
  const reason = signal?.reason
  return reason instanceof Error ? reason : new Error('Execução cancelada.')
}

async function raceWithAbort<T>(
  promises: Iterable<Promise<T>>,
  signal?: AbortSignal
): Promise<T> {
  const work = Promise.race(promises)
  if (!signal) return work
  if (signal.aborted) return Promise.race([Promise.reject(abortError(signal)), work])

  let onAbort: (() => void) | undefined
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(abortError(signal))
    signal.addEventListener('abort', onAbort, { once: true })
  })

  try {
    return await Promise.race([work, aborted])
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
  }
}

/** Validate the entire graph before any task can perform side effects. */
export function validateExecutionGraph(nodes: readonly ExecutionNode[]): void {
  if (!Array.isArray(nodes) || nodes.length === 0 || nodes.length > MAX_NODES) {
    throw new Error(`O plano deve conter entre 1 e ${MAX_NODES} tarefas.`)
  }

  const byKey = new Map<string, ExecutionNode>()
  for (const node of nodes) {
    if (!node || typeof node.key !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(node.key)) {
      throw new Error('Identificador de tarefa inválido.')
    }
    if (byKey.has(node.key)) throw new Error(`Tarefa duplicada: ${node.key}`)
    if (!Array.isArray(node.dependsOn) ||
        node.dependsOn.some((dep: unknown) => typeof dep !== 'string') ||
        new Set(node.dependsOn).size !== node.dependsOn.length) {
      throw new Error(`Dependências inválidas: ${node.key}`)
    }
    byKey.set(node.key, node)
  }

  const indegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const node of nodes) {
    indegree.set(node.key, node.dependsOn.length)
    for (const dependency of node.dependsOn) {
      if (!byKey.has(dependency)) {
        throw new Error(`Dependência inexistente: ${dependency}`)
      }
      if (dependency === node.key) {
        throw new Error(`Autodependência detectada: ${node.key}`)
      }
      dependents.set(dependency, [...(dependents.get(dependency) || []), node.key])
    }
  }

  const queue = [...indegree.entries()]
    .filter(([, degree]) => degree === 0)
    .map(([key]) => key)
  let visited = 0
  while (queue.length) {
    const key = queue.shift()!
    visited++
    for (const dependent of dependents.get(key) || []) {
      const next = (indegree.get(dependent) || 0) - 1
      indegree.set(dependent, next)
      if (next === 0) queue.push(dependent)
    }
  }
  if (visited !== nodes.length) {
    throw new Error('O plano contém dependências circulares.')
  }
}

/**
 * Executes a validated DAG with bounded concurrency, explicit lifecycle states,
 * cancellation and opt-in retries. Failed dependencies are never silently
 * treated as successful; a node must explicitly allow partial inputs.
 */
export async function executeTaskGraph<T>(
  nodes: readonly ExecutionNode[],
  execute: (node: ExecutionNode, context: {
    results: ReadonlyMap<string, T>
    failures: ReadonlyMap<string, unknown>
    signal?: AbortSignal
    attempt: number
  }) => Promise<T>,
  options: ExecutionEngineOptions<T> = {}
): Promise<ExecutionEngineResult<T>> {
  validateExecutionGraph(nodes)

  const concurrency = options.maxConcurrency ?? 3
  const maxRetries = options.maxRetries ?? 0
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
    throw new Error(`A concorrência deve estar entre 1 e ${MAX_CONCURRENCY}.`)
  }
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > MAX_RETRIES) {
    throw new Error(`As tentativas adicionais devem estar entre 0 e ${MAX_RETRIES}.`)
  }

  const results = new Map<string, T>()
  const failures = new Map<string, unknown>()
  const states = new Map<string, ExecutionNodeResult<T>>()
  const pending = new Set(nodes.map(node => node.key))
  const running = new Map<string, Promise<{ key: string; ok: boolean; value?: T; error?: unknown; attempts: number }>>()
  const byKey = new Map(nodes.map(node => [node.key, node]))

  const emit = (node: ExecutionNode, status: ExecutionNodeStatus, attempts: number, value?: T, error?: unknown) => {
    if (states.get(node.key)?.status === 'cancelled') return
    states.set(node.key, { key: node.key, status, attempts, ...(value !== undefined ? { value } : {}), ...(error !== undefined ? { error } : {}) })
    options.onProgress?.({ node, status, attempts, ...(value !== undefined ? { value } : {}), ...(error !== undefined ? { error } : {}) })
  }

  const run = async (node: ExecutionNode) => {
    let attempt = 0
    while (true) {
      if (options.signal?.aborted) throw abortError(options.signal)
      attempt++
      emit(node, 'running', attempt)
      if (options.signal?.aborted) throw abortError(options.signal)
      let value: T
      try {
        value = await execute(node, { results, failures, signal: options.signal, attempt })
        if (options.signal?.aborted) throw abortError(options.signal)
      } catch (error) {
        if (options.signal?.aborted) {
          emit(node, 'cancelled', attempt, undefined, abortError(options.signal))
          return { key: node.key, ok: false, error: abortError(options.signal), attempts: attempt }
        }
        const retry = attempt <= maxRetries &&
          options.shouldRetry?.(error, attempt, node) === true
        if (options.signal?.aborted) throw abortError(options.signal)
        if (!retry) {
          emit(node, 'failed', attempt, undefined, error)
          return { key: node.key, ok: false, error, attempts: attempt }
        }
        continue
      }
      // Observer failures must never trigger a retry of a successful action.
      emit(node, 'completed', attempt, value)
      return { key: node.key, ok: true, value, attempts: attempt }
    }
  }

  try {
  while (pending.size || running.size) {
    if (options.signal?.aborted) {
      for (const key of pending) {
        const node = byKey.get(key)!
        emit(node, 'cancelled', 0, undefined, abortError(options.signal))
      }
      throw abortError(options.signal)
    }

    let changed = false
    for (const key of [...pending]) {
      if (options.signal?.aborted) break
      const node = byKey.get(key)!
      const dependenciesSettled = node.dependsOn.every(dependency => !pending.has(dependency) && !running.has(dependency))
      if (!dependenciesSettled) continue

      const failedDependencies = node.dependsOn.filter(dependency => failures.has(dependency) || states.get(dependency)?.status === 'blocked')
      if (failedDependencies.length && !node.allowFailedDependencies) {
        const error = new Error(`Dependências falharam: ${failedDependencies.join(', ')}`)
        pending.delete(key)
        failures.set(key, error)
        emit(node, 'blocked', 0, undefined, error)
        changed = true
        continue
      }

      if (running.size >= concurrency) continue
      pending.delete(key)
      running.set(key, run(node))
      changed = true
    }

    if (running.size) {
      const settled = await raceWithAbort(running.values(), options.signal)
      if (options.signal?.aborted) throw abortError(options.signal)
      running.delete(settled.key)
      if (!settled.ok) failures.set(settled.key, settled.error)
      else results.set(settled.key, settled.value as T)
      changed = true
    } else if (pending.size && !changed) {
      throw new Error('O plano ficou bloqueado sem tarefas executáveis.')
    }
  }
  if (options.signal?.aborted) throw abortError(options.signal)

  } finally {
    if (options.signal?.aborted) {
      for (const key of [...pending, ...running.keys()]) {
        const state = states.get(key)
        if (state?.status === 'completed' || state?.status === 'failed') continue
        emit(byKey.get(key)!, 'cancelled', state?.attempts ?? 0, undefined, abortError(options.signal))
      }
    }
  }

  const keys = nodes.map(node => node.key)
  return {
    results,
    failures,
    states,
    completed: keys.filter(key => states.get(key)?.status === 'completed'),
    failed: keys.filter(key => states.get(key)?.status === 'failed'),
    blocked: keys.filter(key => states.get(key)?.status === 'blocked'),
    cancelled: keys.filter(key => states.get(key)?.status === 'cancelled')
  }
}
