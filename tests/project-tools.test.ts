import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ToolRegistry } from '../src/tools/registry.js'
import { registerProjectTools } from '../src/tools/project.js'

async function setup(options: { allowWrite?: boolean } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vivant-project-'))
  process.env.VIVANT_PROJECT_ROOT = root
  const registry = new ToolRegistry()
  registerProjectTools(registry, options)
  return { root, registry }
}

test('lista arquivos do projeto autorizado', async () => {
  const { root, registry } = await setup()
  try {
    await fs.writeFile(path.join(root, 'exemplo.ts'), 'const x = 1')
    const result = await registry.execute('programming', 'project.list', {})
    assert.ok(Array.isArray(result.output))
    assert.ok((result.output as Array<{name:string}>).some(x => x.name === 'exemplo.ts'))
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('escreve e lê arquivo do projeto', async () => {
  const { root, registry } = await setup({ allowWrite: true })
  try {
    await registry.execute('programming', 'project.write', {
      path: 'src/novo.ts', content: 'export const ok = true'
    })
    const result = await registry.execute('programming', 'project.read', {
      path: 'src/novo.ts'
    })
    assert.equal((result.output as {content:string}).content, 'export const ok = true')
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})


test('project.write fica desativado por padrão', async () => {
  const { root, registry } = await setup()
  try {
    await assert.rejects(
      registry.execute('programming', 'project.write', {
        path: 'bloqueado.txt', content: 'não deve gravar'
      }),
      /não encontrada/
    )
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('bloqueia caminhos externos e arquivos secretos', async () => {
  const { root, registry } = await setup()
  try {
    await assert.rejects(
      registry.execute('programming', 'project.read', { path: '../fora.txt' }),
      /Caminho inválido/
    )
    await assert.rejects(
      registry.execute('programming', 'project.read', { path: '.env' }),
      /Caminho inválido/
    )
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('somente programming pode escrever arquivos', async () => {
  const { root, registry } = await setup({ allowWrite: true })
  try {
    await assert.rejects(
      registry.execute('research', 'project.write', {
        path: 'teste.txt', content: 'bloqueado'
      }),
      /sem permissão/
    )
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('bloqueia links simbólicos', async () => {
  const { root, registry } = await setup()
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'vivant-outside-'))
  try {
    await fs.writeFile(path.join(outside, 'segredo.txt'), 'segredo')
    await fs.symlink(outside, path.join(root, 'atalho'))
    await assert.rejects(
      registry.execute('programming', 'project.list', { path: 'atalho' }),
      /Links simbólicos/
    )
  } finally {
    await fs.rm(root, { recursive: true, force: true })
    await fs.rm(outside, { recursive: true, force: true })
  }
})

test('aceita somente scripts de verificação autorizados', async () => {
  const { root, registry } = await setup()
  try {
    await assert.rejects(
      registry.execute('programming', 'project.check', { script: 'npm install' }),
      /Argumentos inválidos/
    )
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
