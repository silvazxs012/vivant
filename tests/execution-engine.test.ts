import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  executeTaskGraph,
  validateExecutionGraph,
  type ExecutionNode
} from '../src/orchestrator/execution-engine.js'

test('rejects duplicate, missing, self and circular dependencies before execution', () => {
  assert.throws(() => validateExecutionGraph([
    { key: 'a', dependsOn: [] },
    { key: 'a', dependsOn: [] }
  ]), /duplicada/)
  assert.throws(() => validateExecutionGraph([
    { key: 'a', dependsOn: ['missing'] }
  ]), /inexistente/)
  assert.throws(() => validateExecutionGraph([
    { key: 'a', dependsOn: ['a'] }
  ]), /Autodependência/)
  assert.throws(() => validateExecutionGraph([
    { key: 'a', dependsOn: ['b'] },
    { key: 'b', dependsOn: ['a'] }
  ]), /circulares/)
})

test('validates the complete graph before invoking any task', async () => {
  let executions = 0
  await assert.rejects(executeTaskGraph([
    { key: 'a', dependsOn: ['missing'] }
  ], async () => {
    executions++
    return 'unexpected'
  }), /inexistente/)
  assert.equal(executions, 0)
})

test('runs independent tasks concurrently and waits for dependencies', async () => {
  const nodes: ExecutionNode[] = [
    { key: 'research', dependsOn: [] },
    { key: 'code', dependsOn: [] },
    { key: 'synthesis', dependsOn: ['research', 'code'] }
  ]
  let active = 0
  let peak = 0
  const order: string[] = []
  const result = await executeTaskGraph(nodes, async node => {
    active++
    peak = Math.max(peak, active)
    order.push(`start:${node.key}`)
    await new Promise(resolve => setTimeout(resolve, 5))
    order.push(`end:${node.key}`)
    active--
    return node.key.toUpperCase()
  }, { maxConcurrency: 2 })

  assert.equal(peak, 2)
  assert.equal(result.results.get('synthesis'), 'SYNTHESIS')
  assert.ok(order.indexOf('end:research') < order.indexOf('start:synthesis'))
  assert.ok(order.indexOf('end:code') < order.indexOf('start:synthesis'))
  assert.deepEqual(result.completed, ['research', 'code', 'synthesis'])
})

test('blocks dependents after failure unless partial inputs are explicitly allowed', async () => {
  const result = await executeTaskGraph([
    { key: 'research', dependsOn: [] },
    { key: 'strict', dependsOn: ['research'] },
    { key: 'synthesis', dependsOn: ['research'], allowFailedDependencies: true }
  ], async node => {
    if (node.key === 'research') throw new Error('provider offline')
    return 'partial result'
  })

  assert.deepEqual(result.failed, ['research'])
  assert.deepEqual(result.blocked, ['strict'])
  assert.deepEqual(result.completed, ['synthesis'])
  assert.equal(result.results.get('synthesis'), 'partial result')
})

test('retries only when the explicit retry policy accepts the failure', async () => {
  let attempts = 0
  const result = await executeTaskGraph([
    { key: 'research', dependsOn: [] }
  ], async () => {
    attempts++
    if (attempts === 1) throw Object.assign(new Error('temporary'), { retryable: true })
    return 'done'
  }, {
    maxRetries: 1,
    shouldRetry: error => Boolean((error as { retryable?: boolean }).retryable)
  })

  assert.equal(attempts, 2)
  assert.equal(result.states.get('research')?.attempts, 2)
  assert.equal(result.results.get('research'), 'done')
})

test('does not retry a failure without explicit retry approval', async () => {
  let attempts = 0
  const result = await executeTaskGraph([
    { key: 'task', dependsOn: [] }
  ], async () => {
    attempts++
    throw new Error('not retryable')
  }, { maxRetries: 2, shouldRetry: () => false })

  assert.equal(attempts, 1)
  assert.deepEqual(result.failed, ['task'])
})

test('propagates cancellation and marks tasks that have not started', async () => {
  const controller = new AbortController()
  let started!: () => void
  const hasStarted = new Promise<void>(resolve => { started = resolve })
  const pending = executeTaskGraph([
    { key: 'first', dependsOn: [] },
    { key: 'second', dependsOn: ['first'] }
  ], async (_node, context) => {
    started()
    await new Promise<void>((_resolve, reject) => {
      context.signal?.addEventListener('abort', () => reject(
        context.signal?.reason instanceof Error ? context.signal.reason : new Error('aborted')
      ), { once: true })
    })
    return 'never'
  }, { signal: controller.signal })

  await hasStarted
  controller.abort(new Error('user cancelled'))
  await assert.rejects(pending, /user cancelled/)
})

test('returns promptly on cancellation even if a task ignores its signal', async () => {
  const controller = new AbortController()
  let started!: () => void
  const hasStarted = new Promise<void>(resolve => { started = resolve })
  const pending = executeTaskGraph([
    { key: 'uncooperative', dependsOn: [] },
    { key: 'waiting', dependsOn: ['uncooperative'] }
  ], async () => {
    started()
    return await new Promise<string>(() => {})
  }, { signal: controller.signal })

  await hasStarted
  controller.abort(new Error('stop immediately'))
  await assert.rejects(pending, /stop immediately/)
})

test('enforces concurrency and retry bounds', async () => {
  await assert.rejects(executeTaskGraph([
    { key: 'a', dependsOn: [] }
  ], async () => 'ok', { maxConcurrency: 9 }), /concorrência/)
  await assert.rejects(executeTaskGraph([
    { key: 'a', dependsOn: [] }
  ], async () => 'ok', { maxRetries: 3 }), /tentativas/)
});


test('does not publish late success after cancellation', async () => {
  const controller = new AbortController()
  const statuses: string[] = []
  let finish!: (value: string) => void
  const work = new Promise<string>(resolve => { finish = resolve })
  const pending = executeTaskGraph([{ key: 'a', dependsOn: [] }], async () => work, {
    signal: controller.signal,
    onProgress: progress => statuses.push(progress.status)
  })
  controller.abort(new Error('stop'))
  await assert.rejects(pending, /stop/)
  finish('late success')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(statuses, ['running', 'cancelled'])
})

test('cancellation from running progress prevents dispatch', async () => {
  const controller = new AbortController()
  const calls: string[] = []
  await assert.rejects(executeTaskGraph(
    ['a', 'b'].map(key => ({ key, dependsOn: [] })),
    async node => { calls.push(node.key) },
    { signal: controller.signal, onProgress: event => {
      if (event.status === 'running') controller.abort(new Error('stop'))
    } }
  ), /stop/)
  assert.deepEqual(calls, [])
})

test('completion notification errors never repeat a successful action', async () => {
  let calls = 0
  await assert.rejects(executeTaskGraph([{ key: 'a', dependsOn: [] }],
    async () => ++calls, {
      maxRetries: 2, shouldRetry: () => true,
      onProgress: event => {
        if (event.status === 'completed') throw new Error('notification failed')
      }
    }), /notification failed/)
  assert.equal(calls, 1)
})

test('synchronous abort inside a worker prevents starting its siblings', async () => {
  const controller = new AbortController()
  const calls: string[] = []
  await assert.rejects(executeTaskGraph(
    ['a', 'b'].map(key => ({ key, dependsOn: [] })),
    async node => {
      calls.push(node.key)
      controller.abort(new Error('stop'))
    }, { signal: controller.signal }
  ), /stop/)
  assert.deepEqual(calls, ['a'])
})
