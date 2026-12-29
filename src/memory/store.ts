import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

export type MemoryKind =
  | 'episodic'
  | 'semantic'
  | 'procedural'
  | 'relational'

export type MemoryScope =
  | 'global'
  | 'agent'
  | 'workspace'

export type MemoryStatus = 'active' | 'archived'

export interface CreateMemoryInput {
  title: string
  content: string
  kind: MemoryKind
  scope?: MemoryScope
  scopeId?: string | null
  sourceType?: string | null
  sourceRef?: string | null
  confidence?: number
  tags?: string[]
}

export interface MemoryRecord {
  id: string
  title: string
  content: string
  kind: MemoryKind
  scope: MemoryScope
  scope_id: string | null
  source_type: string | null
  source_ref: string | null
  confidence: number
  tags_json: string
  status: MemoryStatus
  created_at: string
  updated_at: string
}

const KINDS = new Set<MemoryKind>([
  'episodic',
  'semantic',
  'procedural',
  'relational'
])

const SCOPES = new Set<MemoryScope>([
  'global',
  'agent',
  'workspace'
])

const MAX_TITLE = 300
const MAX_CONTENT = 30000
const MAX_TAGS = 30
const MAX_SEARCH = 300
const MAX_RESULTS = 50

export class MemoryStore {
  private db: DatabaseSync

  constructor(path = join(process.cwd(), 'data', 'vivant.sqlite')) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true })
    }

    this.db = new DatabaseSync(path)

    this.db.exec(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        kind TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'global',
        scope_id TEXT,
        source_type TEXT,
        source_ref TEXT,
        confidence REAL NOT NULL DEFAULT 0.5,
        tags_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK(kind IN ('episodic','semantic','procedural','relational')),
        CHECK(scope IN ('global','agent','workspace')),
        CHECK(status IN ('active','archived')),
        CHECK(confidence >= 0 AND confidence <= 1),
        CHECK(
          (scope = 'global' AND scope_id IS NULL) OR
          (scope != 'global' AND scope_id IS NOT NULL)
        )
      );

      CREATE INDEX IF NOT EXISTS idx_memories_scope
        ON memories(scope, scope_id, status);

      CREATE INDEX IF NOT EXISTS idx_memories_kind
        ON memories(kind, status);

      CREATE INDEX IF NOT EXISTS idx_memories_updated
        ON memories(updated_at);

      CREATE TABLE IF NOT EXISTS memory_links (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        relation TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(source_id) REFERENCES memories(id)
          ON DELETE CASCADE,
        FOREIGN KEY(target_id) REFERENCES memories(id)
          ON DELETE CASCADE,
        UNIQUE(source_id, target_id, relation),
        CHECK(source_id != target_id)
      );

      CREATE INDEX IF NOT EXISTS idx_memory_links_source
        ON memory_links(source_id);

      CREATE INDEX IF NOT EXISTS idx_memory_links_target
        ON memory_links(target_id);

      CREATE TABLE IF NOT EXISTS memory_reviews (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        kind TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        conflicting_memory_id TEXT,
        conflicting_memory_updated_at TEXT,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY(conflicting_memory_id) REFERENCES memories(id)
          ON DELETE SET NULL,
        CHECK(kind IN ('episodic','semantic','procedural','relational')),
        CHECK(status IN ('pending','resolved','rejected'))
      );

      CREATE INDEX IF NOT EXISTS idx_memory_reviews_status
        ON memory_reviews(status, created_at);

      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts
        USING fts5(
          memory_id UNINDEXED,
          title,
          content,
          tokenize='unicode61'
        );
    `)

    const reviewColumns = this.db.prepare(
      'PRAGMA table_info(memory_reviews)'
    ).all() as Array<{ name: string }>
    if (!reviewColumns.some(column => column.name === 'conflicting_memory_updated_at')) {
      this.db.exec('ALTER TABLE memory_reviews ADD COLUMN conflicting_memory_updated_at TEXT')
    }
  }

  create(input: CreateMemoryInput): MemoryRecord {
    const title = input.title.trim()
    const content = input.content.trim()
    const kind = input.kind
    const scope = input.scope ?? 'global'
    const scopeId = input.scopeId ?? null
    const confidence = input.confidence ?? 0.5
    const tags = input.tags ?? []

    if (!title || title.length > MAX_TITLE) {
      throw new Error('Título inválido ou muito longo.')
    }

    if (!content || content.length > MAX_CONTENT) {
      throw new Error('Conteúdo inválido ou muito longo.')
    }

    if (!KINDS.has(kind)) {
      throw new Error('Categoria de memória inválida.')
    }

    if (!SCOPES.has(scope)) {
      throw new Error('Escopo de memória inválido.')
    }

    if (
      (scope === 'global' && scopeId !== null) ||
      (scope !== 'global' &&
        (!scopeId || !/^[a-zA-Z0-9._:-]{1,160}$/.test(scopeId)))
    ) {
      throw new Error('Identificador de escopo inválido.')
    }

    if (
      !Number.isFinite(confidence) ||
      confidence < 0 ||
      confidence > 1
    ) {
      throw new Error('Confiança deve estar entre 0 e 1.')
    }

    if (
      !Array.isArray(tags) ||
      tags.length > MAX_TAGS ||
      tags.some(tag =>
        typeof tag !== 'string' ||
        !tag.trim() ||
        tag.length > 60
      )
    ) {
      throw new Error('Lista de tags inválida.')
    }

    const id = randomUUID()
    const now = new Date().toISOString()
    const tagsJson = JSON.stringify(
      [...new Set(tags.map(tag => tag.trim()))]
    )

    this.db.exec('BEGIN IMMEDIATE')

    try {
      this.db.prepare(`
        INSERT INTO memories (
          id, title, content, kind, scope, scope_id,
          source_type, source_ref, confidence, tags_json,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(
        id,
        title,
        content,
        kind,
        scope,
        scopeId,
        input.sourceType ?? null,
        input.sourceRef ?? null,
        confidence,
        tagsJson,
        now,
        now
      )

      this.db.prepare(`
        INSERT INTO memory_fts(memory_id, title, content)
        VALUES (?, ?, ?)
      `).run(id, title, content)

      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }

    return this.get(id)!
  }

  get(id: string): MemoryRecord | null {
    return (this.db.prepare(`
      SELECT * FROM memories WHERE id = ?
    `).get(id) as MemoryRecord | undefined) ?? null
  }

  search(
    query: string,
    options: {
      scope?: MemoryScope
      scopeId?: string
      kind?: MemoryKind
      limit?: number
      match?: 'all' | 'any'
    } = {}
  ): MemoryRecord[] {
    const normalized = query
      .trim()
      .slice(0, MAX_SEARCH)
      .split(/\s+/)
      .map(token => token.replace(/[^\p{L}\p{N}_-]/gu, ''))
      .filter(Boolean)

    if (!normalized.length) return []

    if (options.match !== undefined && options.match !== 'all' && options.match !== 'any') {
      throw new Error('Modo de busca inválido.')
    }

    const expression = normalized
      .map(token => `"${token.replace(/"/g, '""')}"*`)
      .join(options.match === 'any' ? ' OR ' : ' AND ')

    const limit = Math.max(
      1,
      Math.min(options.limit ?? 10, MAX_RESULTS)
    )

    if (options.scope && !SCOPES.has(options.scope)) {
      throw new Error('Escopo de busca inválido.')
    }

    if (options.kind && !KINDS.has(options.kind)) {
      throw new Error('Categoria de busca inválida.')
    }

    const filters = ['m.status = ?']
    const params: (string | number)[] = ['active']

    if (options.scope) {
      filters.push('m.scope = ?')
      params.push(options.scope)
    }

    if (options.scopeId) {
      filters.push('m.scope_id = ?')
      params.push(options.scopeId)
    }

    if (options.kind) {
      filters.push('m.kind = ?')
      params.push(options.kind)
    }

    params.push(limit)

    return this.db.prepare(`
      SELECT m.*
      FROM memory_fts f
      JOIN memories m ON m.id = f.memory_id
      WHERE memory_fts MATCH ?
        AND ${filters.join(' AND ')}
      ORDER BY bm25(memory_fts), m.updated_at DESC
      LIMIT ?
    `).all(expression, ...params) as unknown as MemoryRecord[]
  }

  link(
    sourceId: string,
    targetId: string,
    relation: string
  ): string {
    const normalized = relation.trim()

    if (
      !normalized ||
      normalized.length > 100 ||
      !/^[a-zA-Z0-9._:-]+$/.test(normalized)
    ) {
      throw new Error('Tipo de relação inválido.')
    }

    if (sourceId === targetId) {
      throw new Error('Uma memória não pode se relacionar consigo mesma.')
    }

    const id = randomUUID()
    const now = new Date().toISOString()

    this.db.prepare(`
      INSERT INTO memory_links
        (id, source_id, target_id, relation, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, sourceId, targetId, normalized, now)

    return id
  }

  getLinks(memoryId: string) {
    return this.db.prepare(`
      SELECT l.*,
        source.title AS source_title,
        target.title AS target_title
      FROM memory_links l
      JOIN memories source ON source.id = l.source_id
      JOIN memories target ON target.id = l.target_id
      WHERE l.source_id = ? OR l.target_id = ?
      ORDER BY l.created_at
    `).all(memoryId, memoryId)
  }

  list(options: {
    scope?: MemoryScope
    scopeId?: string
    kind?: MemoryKind
    status?: MemoryStatus
    limit?: number
  } = {}): MemoryRecord[] {
    const limit = options.limit ?? 50
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error('Limite de listagem deve estar entre 1 e 200.')
    }
    if (options.scope && !SCOPES.has(options.scope)) {
      throw new Error('Escopo de listagem inválido.')
    }
    if (options.kind && !KINDS.has(options.kind)) {
      throw new Error('Categoria de listagem inválida.')
    }
    if (options.status && !['active', 'archived'].includes(options.status)) {
      throw new Error('Status de listagem inválido.')
    }
    const filters: string[] = []
    const params: (string | number)[] = []
    if (options.scope) { filters.push('scope = ?'); params.push(options.scope) }
    if (options.scopeId) { filters.push('scope_id = ?'); params.push(options.scopeId) }
    if (options.kind) { filters.push('kind = ?'); params.push(options.kind) }
    if (options.status) { filters.push('status = ?'); params.push(options.status) }
    params.push(limit)
    return this.db.prepare(`
      SELECT * FROM memories
      ${filters.length ? 'WHERE ' + filters.join(' AND ') : ''}
      ORDER BY updated_at DESC
      LIMIT ?
    `).all(...params) as unknown as MemoryRecord[]
  }

  update(id: string, patch: {
    title?: string
    content?: string
    kind?: MemoryKind
    confidence?: number
    tags?: string[]
  }): MemoryRecord {
    const current = this.get(id)
    if (!current) throw new Error('Memória não encontrada.')
    const title = patch.title === undefined ? current.title : patch.title.trim()
    const content = patch.content === undefined ? current.content : patch.content.trim()
    const kind = patch.kind ?? current.kind
    const confidence = patch.confidence ?? current.confidence
    const tags = patch.tags ?? JSON.parse(current.tags_json) as string[]
    if (!title || title.length > MAX_TITLE) throw new Error('Título inválido ou muito longo.')
    if (!content || content.length > MAX_CONTENT) throw new Error('Conteúdo inválido ou muito longo.')
    if (!KINDS.has(kind)) throw new Error('Categoria de memória inválida.')
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
      throw new Error('Confiança deve estar entre 0 e 1.')
    }
    if (!Array.isArray(tags) || tags.length > MAX_TAGS || tags.some(tag =>
      typeof tag !== 'string' || !tag.trim() || tag.length > 60
    )) throw new Error('Lista de tags inválida.')
    const tagsJson = JSON.stringify([...new Set(tags.map(tag => tag.trim()))])
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(current.updated_at) + 1)).toISOString()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare(`
        UPDATE memories SET title = ?, content = ?, kind = ?,
          confidence = ?, tags_json = ?, updated_at = ?
        WHERE id = ?
      `).run(title, content, kind, confidence, tagsJson, updatedAt, id)
      this.db.prepare('DELETE FROM memory_fts WHERE memory_id = ?').run(id)
      this.db.prepare('INSERT INTO memory_fts(memory_id, title, content) VALUES (?, ?, ?)')
        .run(id, title, content)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return this.get(id)!
  }

  createReview(input: {
    title: string
    content: string
    kind: MemoryKind
    tags: string[]
    conflictingMemoryId: string | null
    conflictingMemoryUpdatedAt?: string | null
    reason: string
  }): string {
    const id = randomUUID()
    this.db.prepare(`
      INSERT INTO memory_reviews
        (id, title, content, kind, tags_json, conflicting_memory_id,
         conflicting_memory_updated_at, reason, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      id, input.title, input.content, input.kind,
      JSON.stringify(input.tags), input.conflictingMemoryId,
      input.conflictingMemoryUpdatedAt ?? null,
      input.reason.slice(0, 200), new Date().toISOString()
    )
    return id
  }

  listReviews(status: 'pending' | 'resolved' | 'rejected' = 'pending', limit = 50) {
    if (!['pending', 'resolved', 'rejected'].includes(status)) {
      throw new Error('Status de revisão inválido.')
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error('Limite de revisões inválido.')
    }
    return this.db.prepare(`
      SELECT r.*, m.title AS conflicting_memory_title,
        m.content AS conflicting_memory_content
      FROM memory_reviews r
      LEFT JOIN memories m ON m.id = r.conflicting_memory_id
      WHERE r.status = ?
      ORDER BY r.created_at DESC LIMIT ?
    `).all(status, limit)
  }

  resolveReview(id: string, action: 'accept' | 'reject'): MemoryRecord | null {
    if (action !== 'accept' && action !== 'reject') {
      throw new Error('Ação de revisão inválida.')
    }
    let resultingMemoryId: string | null = null
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const review = this.db.prepare(`
        SELECT * FROM memory_reviews WHERE id = ? AND status = 'pending'
      `).get(id) as {
        id: string; title: string; content: string; kind: MemoryKind;
        tags_json: string; conflicting_memory_id: string | null;
        conflicting_memory_updated_at: string | null
      } | undefined
      if (!review) throw new Error('Revisão pendente não encontrada.')

      if (action === 'accept') {
        const tagsJson = JSON.stringify(
          [...new Set((JSON.parse(review.tags_json) as string[]).map(tag => tag.trim()))]
        )
        const existing = review.conflicting_memory_id
          ? this.get(review.conflicting_memory_id)
          : null

        if (existing?.status === 'active') {
          if (review.conflicting_memory_updated_at &&
              existing.updated_at !== review.conflicting_memory_updated_at) {
            throw new Error('Memória alterada desde a criação da revisão; gere uma nova revisão.')
          }
          resultingMemoryId = existing.id
          const now = new Date(Math.max(Date.now(), Date.parse(existing.updated_at) + 1)).toISOString()
          this.db.prepare(`
            UPDATE memories SET title = ?, content = ?, kind = ?,
              confidence = 0.9, tags_json = ?, updated_at = ?
            WHERE id = ?
          `).run(review.title, review.content, review.kind, tagsJson, now, existing.id)
          this.db.prepare('DELETE FROM memory_fts WHERE memory_id = ?').run(existing.id)
          this.db.prepare('INSERT INTO memory_fts(memory_id, title, content) VALUES (?, ?, ?)')
            .run(existing.id, review.title, review.content)
        } else {
          resultingMemoryId = randomUUID()
          const now = new Date().toISOString()
          this.db.prepare(`
            INSERT INTO memories (
              id, title, content, kind, scope, scope_id, source_type,
              source_ref, confidence, tags_json, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'global', NULL, 'memory_review',
              NULL, 0.9, ?, 'active', ?, ?)
          `).run(resultingMemoryId, review.title, review.content,
            review.kind, tagsJson, now, now)
          this.db.prepare('INSERT INTO memory_fts(memory_id, title, content) VALUES (?, ?, ?)')
            .run(resultingMemoryId, review.title, review.content)
        }
      }

      this.db.prepare(`
        UPDATE memory_reviews SET status = ?, resolved_at = ?
        WHERE id = ? AND status = 'pending'
      `).run(action === 'accept' ? 'resolved' : 'rejected',
        new Date().toISOString(), id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return resultingMemoryId ? this.get(resultingMemoryId) : null
  }

  archive(id: string): void {
    this.db.prepare(`
      UPDATE memories
      SET status = 'archived', updated_at = ?
      WHERE id = ?
    `).run(new Date().toISOString(), id)
  }

  delete(id: string): void {
    this.db.exec('BEGIN IMMEDIATE')

    try {
      this.db.prepare(`
        DELETE FROM memory_fts WHERE memory_id = ?
      `).run(id)

      this.db.prepare(`
        DELETE FROM memories WHERE id = ?
      `).run(id)

      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }


  /**
   * Verifica a integridade do SQLite, das relações e da projeção FTS5.
   * Não altera os dados.
   */
  verifyIntegrity() {
    const sqliteRows = this.db.prepare(
      'PRAGMA integrity_check'
    ).all() as Array<{ integrity_check: string }>

    const foreignKeyViolations = this.db.prepare(
      'PRAGMA foreign_key_check'
    ).all()

    const missingFtsRecords = this.db.prepare(`
      SELECT m.id
      FROM memories m
      LEFT JOIN memory_fts f ON f.memory_id = m.id
      WHERE f.memory_id IS NULL
    `).all() as Array<{ id: string }>

    const staleFtsRecords = this.db.prepare(`
      SELECT m.id
      FROM memories m
      JOIN memory_fts f ON f.memory_id = m.id
      WHERE f.title != m.title OR f.content != m.content
    `).all() as Array<{ id: string }>

    let ftsError: string | null = null

    try {
      this.db.prepare(`
        INSERT INTO memory_fts(memory_fts)
        VALUES ('integrity-check')
      `).run()
    } catch (error) {
      ftsError = error instanceof Error
        ? error.message
        : String(error)
    }

    const sqliteIntegrity = sqliteRows.map(
      row => row.integrity_check
    )

    const ok =
      sqliteIntegrity.length === 1 &&
      sqliteIntegrity[0] === 'ok' &&
      foreignKeyViolations.length === 0 &&
      missingFtsRecords.length === 0 &&
      staleFtsRecords.length === 0 &&
      ftsError === null

    return {
      ok,
      sqliteIntegrity,
      foreignKeyViolations,
      missingFtsRecords: missingFtsRecords.map(row => row.id),
      staleFtsRecords: staleFtsRecords.map(row => row.id),
      ftsError
    }
  }

  /**
   * Reconstrói o índice FTS5 usando os dados oficiais do SQLite.
   * Memórias arquivadas também permanecem indexadas; search filtra status.
   */
  rebuildSearchIndex(): void {
    this.db.exec('BEGIN IMMEDIATE')

    try {
      this.db.exec('DELETE FROM memory_fts')

      this.db.exec(`
        INSERT INTO memory_fts(memory_id, title, content)
        SELECT id, title, content
        FROM memories
      `)

      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  close(): void {
    this.db.close()
  }
}

let memoryStoreInstance: MemoryStore | undefined

export function getMemoryStore(): MemoryStore {
  if (!memoryStoreInstance) {
    memoryStoreInstance = new MemoryStore()
  }
  return memoryStoreInstance
}
