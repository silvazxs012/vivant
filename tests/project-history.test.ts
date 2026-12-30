import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ProjectHistory } from '../src/tools/project-history.js'

async function fixture() {
  const temporary = await mkdtemp(join(tmpdir(), 'vivant-project-history-'))
  const project = join(temporary, 'project')
  const history = join(temporary, 'history')
  await mkdir(project)
  return { temporary, project, history, manager: new ProjectHistory(project, history) }
}

test('restores the exact previous contents of an existing project file', async () => {
  const f = await fixture()
  try {
    const file = join(f.project, 'app.ts')
    await writeFile(file, 'const value = 1\n')
    const id = await f.manager.prepare('app.ts', 'const value = 2\n')
    await writeFile(file, 'const value = 2\n')
    await f.manager.commit(id)

    const history = await f.manager.list('app.ts')
    assert.equal(history.length, 1)
    assert.equal(history[0].id, id)
    assert.equal(history[0].status, 'committed')

    const result = await f.manager.rollback(id)
    assert.deepEqual(result, { path: 'app.ts', restored: 'previous_version' })
    assert.equal(await readFile(file, 'utf8'), 'const value = 1\n')
    assert.equal((await f.manager.list('app.ts'))[0].status, 'rolled_back')
    await assert.rejects(f.manager.rollback(id), /Somente snapshots confirmados/)
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})

test('rollback removes a file that was created by the recorded write', async () => {
  const f = await fixture()
  try {
    const file = join(f.project, 'new.ts')
    const id = await f.manager.prepare('new.ts', 'export const created = true\n')
    await writeFile(file, 'export const created = true\n')
    await f.manager.commit(id)

    const result = await f.manager.rollback(id)
    assert.deepEqual(result, { path: 'new.ts', restored: 'removed_created_file' })
    await assert.rejects(readFile(file), { code: 'ENOENT' })
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})

test('detects a concurrent edit before applying the prepared write', async () => {
  const f = await fixture()
  try {
    const file = join(f.project, 'app.ts')
    await writeFile(file, 'original')
    const id = await f.manager.prepare('app.ts', 'planned')
    await writeFile(file, 'external edit')
    await assert.rejects(f.manager.verifyUnchanged(id), /alterado antes da gravação/)
    assert.equal(await readFile(file, 'utf8'), 'external edit')
    await f.manager.discard(id)
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})

test('refuses rollback when the target changed after the snapshot', async () => {
  const f = await fixture()
  try {
    const file = join(f.project, 'app.ts')
    await writeFile(file, 'original')
    const id = await f.manager.prepare('app.ts', 'planned')
    await writeFile(file, 'planned')
    await f.manager.commit(id)
    await writeFile(file, 'external change')

    await assert.rejects(f.manager.rollback(id), /Conflito: o arquivo mudou/)
    assert.equal(await readFile(file, 'utf8'), 'external change')
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})

test('does not expose prepared or other-project snapshots in history', async () => {
  const f = await fixture()
  try {
    await writeFile(join(f.project, 'app.ts'), 'original')
    const id = await f.manager.prepare('app.ts', 'next')
    assert.equal((await f.manager.list()).length, 0)
    await writeFile(join(f.project, 'app.ts'), 'next')
    await f.manager.commit(id)
    assert.equal((await f.manager.list()).length, 1)
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})

test('rejects traversal, protected paths and symbolic links', async () => {
  const f = await fixture()
  try {
    await assert.rejects(f.manager.prepare('../outside', 'x'), /Caminho protegido/)
    await assert.rejects(f.manager.prepare('data/secret.txt', 'x'), /Caminho protegido/)
    await writeFile(join(f.temporary, 'outside.txt'), 'private')
    await symlink(join(f.temporary, 'outside.txt'), join(f.project, 'linked.txt'))
    await assert.rejects(f.manager.prepare('linked.txt', 'replace'), /Links simbólicos/)
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})

test('rejects nested symbolic links and a custom history directory inside the project', async () => {
  const f = await fixture()
  try {
    await mkdir(join(f.project, 'real'))
    await writeFile(join(f.project, 'real', 'file.txt'), 'safe')
    await symlink(join(f.project, 'real'), join(f.project, 'linked-dir'))
    await assert.rejects(f.manager.prepare('linked-dir/file.txt', 'replace'), /Links simbólicos/)
    assert.throws(() => new ProjectHistory(f.project, join(f.project, '.history')), /fora da pasta do projeto/)
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})

test('blocks overwriting an existing file that cannot be safely backed up', async () => {
  const f = await fixture()
  try {
    await writeFile(join(f.project, 'large.txt'), Buffer.alloc(1024 * 1024 + 1, 1))
    await assert.rejects(f.manager.prepare('large.txt', 'replacement'), /limite seguro de backup/)
  } finally {
    await rm(f.temporary, { recursive: true, force: true })
  }
})
