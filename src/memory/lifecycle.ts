import type { MemoryRecord } from './store.js'
import { MemoryStore } from './store.js'
import { MemoryMarkdown } from './markdown.js'

export interface MemoryLifecycleResult {
  memory: MemoryRecord
  markdownSynced: boolean
}

export interface MemoryDeletionResult {
  deleted: boolean
  markdownRemoved: boolean
}

/**
 * Coordena o ciclo de vida entre SQLite e projeção Markdown.
 * SQLite permanece como fonte oficial.
 */
export class MemoryLifecycle {
  constructor(
    private readonly store: MemoryStore,
    private readonly markdown: MemoryMarkdown
  ) {}

  archive(id: string): MemoryLifecycleResult {
    const existing = this.store.get(id)

    if (!existing) {
      throw new Error('Memória não encontrada.')
    }

    this.store.archive(id)

    const memory = this.store.get(id)
    if (!memory) {
      throw new Error('Memória não encontrada após arquivamento.')
    }

    try {
      this.markdown.sync(id)
      return { memory, markdownSynced: true }
    } catch {
      return { memory, markdownSynced: false }
    }
  }

  delete(id: string): MemoryDeletionResult {
    if (!this.store.get(id)) {
      return { deleted: false, markdownRemoved: false }
    }

    this.store.delete(id)

    try {
      this.markdown.remove(id)
      return { deleted: true, markdownRemoved: true }
    } catch {
      // A memória foi removida do SQLite.
      // Uma projeção residual pode ser removida posteriormente.
      return { deleted: true, markdownRemoved: false }
    }
  }
}
