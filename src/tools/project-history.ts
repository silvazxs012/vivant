import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, rm, lstat, realpath, unlink } from 'node:fs/promises'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'

interface SnapshotRecord {
  id: string
  root: string
  path: string
  existed: boolean
  previousContent: string | null
  previousHash: string | null
  nextHash: string
  createdAt: string
  status: 'prepared' | 'committed' | 'rolled_back'
}

export interface ProjectSnapshotSummary {
  id: string
  path: string
  existed: boolean
  createdAt: string
  status: 'committed' | 'rolled_back'
}

const MAX_BACKUP_BYTES = 1024 * 1024
const BLOCKED_SEGMENTS = new Set([
  '.git', 'node_modules', '.ssh', '.gnupg',
  'backups', 'data', 'secrets', 'credentials'
])

function hash(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex')
}

function validateRelativePath(value: string): void {
  if (!value || value.length > 500 || value.includes('\\') || isAbsolute(value)) {
    throw new Error('Caminho inválido para histórico do projeto.')
  }
  const parts = value.split('/')
  if (parts.some(part =>
    !part || part === '.' || part === '..' ||
    BLOCKED_SEGMENTS.has(part) || part.startsWith('.env')
  )) {
    throw new Error('Caminho protegido para histórico do projeto.')
  }
}

export class ProjectHistory {
  private readonly historyRoot: string

  private readonly projectRoot: string

  constructor(
    projectRoot: string,
    historyRoot?: string
  ) {
    this.projectRoot = resolve(projectRoot)
    this.historyRoot = resolve(historyRoot ?? resolve(process.cwd(), 'data', 'project-history'))
    if (historyRoot) {
      const rel = relative(this.projectRoot, this.historyRoot)
      if (!rel || (!rel.startsWith('..') && !isAbsolute(rel))) {
        throw new Error('O histórico personalizado precisa ficar fora da pasta do projeto.')
      }
    }
  }

  private async ensureHistoryRoot(): Promise<string> {
    await mkdir(this.historyRoot, { recursive: true })
    const info = await lstat(this.historyRoot)
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error('Diretório de histórico inseguro.')
    }
    return realpath(this.historyRoot)
  }

  private async resolveTarget(relativePath: string): Promise<{ root: string; target: string }> {
    validateRelativePath(relativePath)
    const root = await realpath(this.projectRoot)
    const target = resolve(root, relativePath)
    const rel = relative(root, target)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error('Caminho fora do projeto.')
    }

    const parts = relativePath.split('/')
    let current = root
    for (let index = 0; index < parts.length; index++) {
      current = join(current, parts[index])
      try {
        const info = await lstat(current)
        if (info.isSymbolicLink()) throw new Error('Links simbólicos não são permitidos no projeto.')
        if (index < parts.length - 1 && !info.isDirectory()) {
          throw new Error('Um componente do caminho não é diretório.')
        }
        if (index === parts.length - 1 && !info.isFile()) {
          throw new Error('O destino precisa ser um arquivo regular.')
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== 'ENOENT' || index < parts.length - 1) throw error
      }
    }
    const parent = await realpath(dirname(target))
    const parentRel = relative(root, parent)
    if (parentRel.startsWith('..') || isAbsolute(parentRel)) {
      throw new Error('Diretório fora do projeto.')
    }
    return { root, target }
  }

  private async readSnapshot(id: string): Promise<SnapshotRecord> {
    const root = await this.ensureHistoryRoot()
    const file = join(root, `${id}.json`)
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BACKUP_BYTES * 2) {
      throw new Error('Snapshot inválido ou inacessível.')
    }
    const record = JSON.parse(await readFile(file, 'utf8')) as SnapshotRecord
    if (!record || record.id !== id || !['prepared', 'committed', 'rolled_back'].includes(record.status)) {
      throw new Error('Metadados do snapshot inválidos.')
    }
    return record
  }

  private async writeSnapshot(record: SnapshotRecord): Promise<void> {
    const root = await this.ensureHistoryRoot()
    const target = join(root, `${record.id}.json`)
    const temporary = `${target}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(record), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
      await rename(temporary, target)
    } finally {
      await rm(temporary, { force: true })
    }
  }

  async prepare(relativePath: string, nextContent: string): Promise<string> {
    if (typeof nextContent !== 'string' || Buffer.byteLength(nextContent, 'utf8') > MAX_BACKUP_BYTES) {
      throw new Error('Conteúdo excede o limite de snapshot.')
    }
    const { root, target } = await this.resolveTarget(relativePath)
    let previous: Buffer | null = null
    try {
      previous = await readFile(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (previous && previous.length > MAX_BACKUP_BYTES) {
      throw new Error('Arquivo existente excede o limite seguro de backup; escrita bloqueada.')
    }

    const record: SnapshotRecord = {
      id: randomUUID(),
      root,
      path: relativePath,
      existed: previous !== null,
      previousContent: previous ? previous.toString('base64') : null,
      previousHash: previous ? hash(previous) : null,
      nextHash: hash(Buffer.from(nextContent, 'utf8')),
      createdAt: new Date().toISOString(),
      status: 'prepared'
    }
    await this.writeSnapshot(record)
    return record.id
  }

  async verifyUnchanged(id: string): Promise<void> {
    const record = await this.readSnapshot(id)
    if (record.status !== 'prepared') throw new Error('Snapshot não está aguardando confirmação.')
    const { root, target } = await this.resolveTarget(record.path)
    if (root !== record.root) throw new Error('O snapshot pertence a outro projeto.')
    let current: Buffer | null = null
    try {
      current = await readFile(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (record.existed) {
      if (!current || hash(current) !== record.previousHash) {
        throw new Error('Conflito: o arquivo foi alterado antes da gravação. Nenhuma alteração foi aplicada.')
      }
    } else if (current) {
      throw new Error('Conflito: o arquivo foi criado por outro processo antes da gravação.')
    }
  }

  async commit(id: string): Promise<void> {
    const record = await this.readSnapshot(id)
    if (record.status !== 'prepared') throw new Error('Snapshot não está aguardando confirmação.')
    record.status = 'committed'
    await this.writeSnapshot(record)
  }

  async discard(id: string): Promise<void> {
    const root = await this.ensureHistoryRoot()
    await rm(join(root, `${id}.json`), { force: true })
  }

  async abortPrepared(id: string): Promise<void> {
    const record = await this.readSnapshot(id)
    if (record.status !== 'prepared') throw new Error('Snapshot não está aguardando confirmação.')
    const { root, target } = await this.resolveTarget(record.path)
    if (root !== record.root) throw new Error('O snapshot pertence a outro projeto.')
    const current = await readFile(target)
    if (hash(current) !== record.nextHash) {
      throw new Error('Conflito: o arquivo mudou antes da confirmação. Backup preservado.')
    }
    if (record.existed && record.previousContent !== null) {
      const previous = Buffer.from(record.previousContent, 'base64')
      if (hash(previous) !== record.previousHash) throw new Error('Backup corrompido; restauração bloqueada.')
      const temporary = `${target}.vivant-abort-${randomUUID()}.tmp`
      try {
        await writeFile(temporary, previous, { flag: 'wx', mode: 0o600 })
        await rename(temporary, target)
      } finally {
        await rm(temporary, { force: true })
      }
    } else {
      await unlink(target)
    }
    await this.discard(id)
  }

  async list(relativePath?: string): Promise<ProjectSnapshotSummary[]> {
    if (relativePath !== undefined) validateRelativePath(relativePath)
    const root = await this.ensureHistoryRoot()
    const { readdir } = await import('node:fs/promises')
    const names = await readdir(root)
    const records: ProjectSnapshotSummary[] = []
    for (const name of names.filter(item => /^[0-9a-f-]{36}\.json$/i.test(item))) {
      try {
        const record = await this.readSnapshot(name.slice(0, -5))
        if (record.root !== await realpath(this.projectRoot)) continue
        if (record.status === 'prepared') continue
        if (relativePath !== undefined && record.path !== relativePath) continue
        records.push({
          id: record.id,
          path: record.path.slice(0, 240),
          existed: record.existed,
          createdAt: record.createdAt,
          status: record.status as 'committed' | 'rolled_back'
        })
      } catch {
        // Corrupted records are excluded from listings and never used for rollback.
      }
    }
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20)
  }

  async rollback(id: string): Promise<{ path: string; restored: 'previous_version' | 'removed_created_file' }> {
    const record = await this.readSnapshot(id)
    if (record.status !== 'committed') throw new Error('Somente snapshots confirmados e ainda não revertidos podem ser usados.')
    const { root, target } = await this.resolveTarget(record.path)
    if (root !== record.root) throw new Error('O snapshot pertence a outro projeto.')

    let current: Buffer
    try {
      current = await readFile(target)
    } catch {
      throw new Error('Conflito: o arquivo atual não existe mais; nenhuma reversão foi aplicada.')
    }
    if (hash(current) !== record.nextHash) {
      throw new Error('Conflito: o arquivo mudou depois do snapshot. Nenhuma reversão foi aplicada.')
    }

    if (record.existed && record.previousContent !== null) {
      const previous = Buffer.from(record.previousContent, 'base64')
      if (hash(previous) !== record.previousHash) throw new Error('Backup corrompido; reversão bloqueada.')
      const temporary = `${target}.vivant-rollback-${randomUUID()}.tmp`
      try {
        await writeFile(temporary, previous, { flag: 'wx', mode: 0o600 })
        await rename(temporary, target)
      } finally {
        await rm(temporary, { force: true })
      }
      record.status = 'rolled_back'
      await this.writeSnapshot(record)
      return { path: record.path, restored: 'previous_version' }
    }

    await unlink(target)
    record.status = 'rolled_back'
    await this.writeSnapshot(record)
    return { path: record.path, restored: 'removed_created_file' }
  }
}
