import { promises as fs } from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ToolRegistry } from './registry.js'
import { ProjectHistory } from './project-history.js'

const execFileAsync = promisify(execFile)
const BLOCKED = new Set([
  '.git', 'node_modules', '.ssh', '.gnupg',
  'backups', 'data', 'secrets', 'credentials'
])

function rootPath(): string {
  return path.resolve(process.env.VIVANT_PROJECT_ROOT || process.cwd())
}

function validArgs(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null &&
    !Array.isArray(input)
}

function validPathInput(input: unknown): input is Record<string, unknown> {
  if (!validArgs(input)) return false
  return Object.keys(input).every(k => k === 'path') &&
    (input.path === undefined ||
      (typeof input.path === 'string' && input.path.length <= 500))
}

function validRead(input: unknown): input is Record<string, unknown> {
  return validPathInput(input) && typeof input.path === 'string' &&
    input.path.length > 0
}

function validWrite(input: unknown): input is Record<string, unknown> {
  return validArgs(input) &&
    Object.keys(input).every(k => k === 'path' || k === 'content') &&
    typeof input.path === 'string' && input.path.length > 0 &&
    input.path.length <= 500 &&
    typeof input.content === 'string' &&
    input.content.length <= 30000
}

function validHistory(input: unknown): input is Record<string, unknown> {
  if (!validArgs(input)) return false
  return Object.keys(input).every(key => key === 'path') &&
    (input.path === undefined ||
      (typeof input.path === 'string' && input.path.length <= 500))
}

function validRollback(input: unknown): input is Record<string, unknown> {
  return validArgs(input) &&
    Object.keys(input).length === 1 &&
    typeof input.snapshotId === 'string' &&
    /^[0-9a-f-]{36}$/i.test(input.snapshotId)
}

function validCheck(input: unknown): input is Record<string, unknown> {
  return validArgs(input) &&
    Object.keys(input).length === 1 &&
    ['npm test', 'npm run check', 'npm run build'].includes(
      String(input.script)
    )
}

async function resolveSafe(relative: string, createParents = false): Promise<string> {
  const root = await fs.realpath(rootPath())

  if (relative !== '') {
    if (relative.includes('\\') || path.isAbsolute(relative))
      throw new Error('Caminho inválido ou protegido.')

    const parts = relative.split('/')
    if (parts.some(part =>
      !part || part === '.' || part === '..' ||
      BLOCKED.has(part) || part.startsWith('.env')
    )) throw new Error('Caminho inválido ou protegido.')
  }

  const parts = relative === '' ? [] : relative.split('/')
  let current = root

  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i])
    try {
      const stat = await fs.lstat(current)
      if (stat.isSymbolicLink())
        throw new Error('Links simbólicos não são permitidos.')
      if (i < parts.length - 1 && !stat.isDirectory())
        throw new Error('Diretório inválido.')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') throw error
      if (createParents && i < parts.length - 1) {
        await fs.mkdir(current, { recursive: false })
      }
    }
  }

  const resolved = path.resolve(root, relative)
  if (resolved !== root && !resolved.startsWith(root + path.sep))
    throw new Error('Caminho fora do projeto.')

  return resolved
}

export function registerProjectTools(
  registry: ToolRegistry,
  options: { allowWrite?: boolean } = {}
): void {
  const history = new ProjectHistory(
    rootPath(),
    process.env.VIVANT_PROJECT_HISTORY_DIR?.trim() || undefined
  )

  registry.register({
    name: 'project.list',
    description: 'Lista arquivos e diretórios do projeto autorizado.',
    agents: ['programming', 'research', 'audit', 'reasoning'],
    timeoutMs: 5000,
    validate: validPathInput,
    execute: async ({ path: relative }) => {
      const target = await resolveSafe(String(relative ?? ''))
      const entries = await fs.readdir(target, { withFileTypes: true })
      return entries
        .filter(entry => !BLOCKED.has(entry.name) &&
          !entry.name.startsWith('.env'))
        .slice(0, 200)
        .map(entry => ({
          name: entry.name,
          type: entry.isDirectory() ? 'directory' : 'file'
        }))
    }
  })

  registry.register({
    name: 'project.read',
    description: 'Lê um arquivo de texto do projeto autorizado.',
    agents: ['programming', 'research', 'audit', 'reasoning'],
    timeoutMs: 5000,
    validate: validRead,
    execute: async ({ path: relative }) => {
      const target = await resolveSafe(String(relative))
      const stat = await fs.lstat(target)
      if (!stat.isFile() || stat.size > 30000)
        throw new Error('Arquivo inválido ou maior que 30 KB.')
      return {
        path: relative,
        content: await fs.readFile(target, 'utf8')
      }
    }
  })

  if (options.allowWrite === true) {
    registry.register({
      name: 'project.write',
      description: 'Cria ou atualiza arquivo no projeto autorizado, com snapshot recuperável e proteção contra edição concorrente.',
      agents: ['programming'],
      timeoutMs: 10000,
      validate: validWrite,
      execute: async ({ path: relative, content }) => {
        const target = await resolveSafe(String(relative), true)
        const snapshotId = await history.prepare(String(relative), String(content))
        const temp = `${target}.vivant-${process.pid}-${Date.now()}.tmp`
        let wrote = false
        try {
          await fs.writeFile(temp, String(content), {
            encoding: 'utf8',
            flag: 'wx'
          })
          await history.verifyUnchanged(snapshotId)
          await fs.rename(temp, target)
          wrote = true
          await history.commit(snapshotId)
        } catch (error) {
          if (wrote) {
            // If snapshot confirmation fails after the write, restore the
            // previous bytes while the prepared backup is still available.
            await history.abortPrepared(snapshotId).catch(() => undefined)
          } else {
            await history.discard(snapshotId).catch(() => undefined)
          }
          throw error
        } finally {
          await fs.rm(temp, { force: true })
        }
        return { success: true, path: relative, snapshotId }
      }
    })
  }

  registry.register({
    name: 'project.history',
    description: 'Lista versões anteriores gravadas pela VIVANT, com identificadores de snapshot para reversão segura.',
    agents: ['programming', 'audit'],
    timeoutMs: 5000,
    validate: validHistory,
    execute: async ({ path: relative }) => ({
      snapshots: await history.list(typeof relative === 'string' ? relative : undefined)
    })
  })

  if (options.allowWrite === true) {
    registry.register({
      name: 'project.rollback',
      description: 'Reverte um snapshot de arquivo criado por project.write; recusa a reversão se o arquivo mudou desde o snapshot.',
      agents: ['programming'],
      timeoutMs: 10000,
      validate: validRollback,
      execute: async ({ snapshotId }) => ({
        success: true,
        ...(await history.rollback(String(snapshotId)))
      })
    })
  }

  registry.register({
    name: 'project.check',
    description: 'Executa testes, verificação TypeScript ou build do projeto.',
    agents: ['programming', 'audit'],
    timeoutMs: 110000,
    validate: validCheck,
    execute: async ({ script }, signal) => {
      const cwd = rootPath()
      const [command, ...args] = String(script).split(' ')
      try {
        const result = await execFileAsync(command, args, {
          cwd,
          timeout: 105000,
          maxBuffer: 65536,
          windowsHide: true,
          ...(signal ? { signal } : {})
        })
        return {
          success: true,
          output: `${result.stdout}\n${result.stderr}`.slice(-6500)
        }
      } catch (error) {
        const e = error as Error & {
          stdout?: string
          stderr?: string
        }
        return {
          success: false,
          output: `${e.stdout || ''}\n${e.stderr || ''}\n${e.message}`.slice(-6500)
        }
      }
    }
  })
}
