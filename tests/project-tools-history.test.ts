import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ToolRegistry } from '../src/tools/registry.js'
import { registerProjectTools } from '../src/tools/project.js'

async function withProject<T>(run: (root: string, history: string, registry: ToolRegistry) => Promise<T>): Promise<T> {
  const temporary = await mkdtemp(join(tmpdir(), 'vivant-project-tools-'))
  const root = join(temporary, 'project')
  const history = join(temporary, 'history')
  await mkdir(root)
  const previousRoot = process.env.VIVANT_PROJECT_ROOT
  const previousHistory = process.env.VIVANT_PROJECT_HISTORY_DIR
  process.env.VIVANT_PROJECT_ROOT = root
  process.env.VIVANT_PROJECT_HISTORY_DIR = history
  const registry = new ToolRegistry()
  registerProjectTools(registry, { allowWrite: true })
  try {
    return await run(root, history, registry)
  } finally {
    if (previousRoot === undefined) delete process.env.VIVANT_PROJECT_ROOT
    else process.env.VIVANT_PROJECT_ROOT = previousRoot
    if (previousHistory === undefined) delete process.env.VIVANT_PROJECT_HISTORY_DIR
    else process.env.VIVANT_PROJECT_HISTORY_DIR = previousHistory
    await rm(temporary, { recursive: true, force: true })
  }
}

test('project.write creates a snapshot that project.rollback can safely restore', async () => {
  await withProject(async (root, _history, registry) => {
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'src', 'app.ts'), 'export const version = 1\n')

    const written = await registry.execute('programming', 'project.write', {
      path: 'src/app.ts',
      content: 'export const version = 2\n'
    })
    const output = written.output as { snapshotId: string; success: boolean }
    assert.equal(output.success, true)
    assert.match(output.snapshotId, /^[0-9a-f-]{36}$/i)
    assert.equal(await readFile(join(root, 'src', 'app.ts'), 'utf8'), 'export const version = 2\n')

    const listed = await registry.execute('programming', 'project.history', { path: 'src/app.ts' })
    const snapshots = (listed.output as { snapshots: Array<{ id: string }> }).snapshots
    assert.equal(snapshots.length, 1)
    assert.equal(snapshots[0].id, output.snapshotId)

    const rolledBack = await registry.execute('programming', 'project.rollback', {
      snapshotId: output.snapshotId
    })
    assert.equal((rolledBack.output as { restored: string }).restored, 'previous_version')
    assert.equal(await readFile(join(root, 'src', 'app.ts'), 'utf8'), 'export const version = 1\n')
  })
})

test('project.rollback refuses to overwrite a file changed after project.write', async () => {
  await withProject(async (root, _history, registry) => {
    const written = await registry.execute('programming', 'project.write', {
      path: 'created.ts',
      content: 'export const created = true\n'
    })
    const snapshotId = (written.output as { snapshotId: string }).snapshotId
    await writeFile(join(root, 'created.ts'), 'manual external edit')

    await assert.rejects(registry.execute('programming', 'project.rollback', {
      snapshotId
    }), /Conflito: o arquivo mudou/)
    assert.equal(await readFile(join(root, 'created.ts'), 'utf8'), 'manual external edit')
  })
})

test('project.rollback is not registered when project writes are disabled', async () => {
  const registry = new ToolRegistry()
  registerProjectTools(registry, { allowWrite: false })
  assert.throws(() => registry.listForAgent('programming').find(item =>
    item.name === 'project.rollback'
  ) || (() => { throw new Error('rollback missing') })(), /rollback missing/)
})
