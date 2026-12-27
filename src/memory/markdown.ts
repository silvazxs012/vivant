import {
  mkdirSync,
  lstatSync,
  realpathSync,
  writeFileSync,
  renameSync,
  unlinkSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { MemoryRecord } from './store.js'
import { MemoryStore } from './store.js'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function yamlString(value: string | null): string {
  return value === null ? 'null' : JSON.stringify(value)
}

function renderMemory(memory: MemoryRecord): string {
  const tags = JSON.parse(memory.tags_json) as string[]

  return [
    '---',
    'schema_version: 1',
    `id: ${yamlString(memory.id)}`,
    `title: ${yamlString(memory.title)}`,
    `kind: ${memory.kind}`,
    `scope: ${memory.scope}`,
    `scope_id: ${yamlString(memory.scope_id)}`,
    `source_type: ${yamlString(memory.source_type)}`,
    `source_ref: ${yamlString(memory.source_ref)}`,
    `confidence: ${memory.confidence}`,
    `tags: ${JSON.stringify(tags)}`,
    `status: ${memory.status}`,
    `created_at: ${yamlString(memory.created_at)}`,
    `updated_at: ${yamlString(memory.updated_at)}`,
    '---',
    '',
    memory.content,
    ''
  ].join('\n')
}

export class MemoryMarkdown {
  private directory: string

  constructor(
    private readonly store: MemoryStore,
    directory = resolve(process.cwd(), 'data', 'memory', 'notes')
  ) {
    const requested = resolve(directory)
    mkdirSync(requested, { recursive: true })

    const stat = lstatSync(requested)
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error('Diretório de memórias Markdown inválido.')
    }

    this.directory = realpathSync(requested)
  }

  private validateId(id: string): void {
    if (!UUID_PATTERN.test(id)) {
      throw new Error('Identificador de memória inválido.')
    }
  }

  private filePath(id: string): string {
    this.validateId(id)
    return join(this.directory, `${id}.md`)
  }

  /**
   * Gera ou atualiza a representação Markdown de uma memória.
   * O SQLite continua sendo a fonte oficial dos dados.
   */
  sync(id: string): string {
    const target = this.filePath(id)
    const memory = this.store.get(id)

    if (!memory) {
      throw new Error('Memória não encontrada.')
    }

    const temporary = join(
      this.directory,
      `.${id}.${randomUUID()}.tmp`
    )

    try {
      writeFileSync(temporary, renderMemory(memory), {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600
      })

      renameSync(temporary, target)
      return target
    } catch (error) {
      try {
        unlinkSync(temporary)
      } catch {
        // O arquivo temporário pode já ter sido removido.
      }
      throw error
    }
  }

  /**
   * Remove somente a projeção Markdown.
   * Não apaga a memória do SQLite.
   */
  remove(id: string): void {
    const target = this.filePath(id)

    try {
      const stat = lstatSync(target)
      if (stat.isDirectory()) {
        throw new Error('O destino Markdown não é um arquivo.')
      }
      unlinkSync(target)
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return
      }
      throw error
    }
  }
}
