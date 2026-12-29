import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

export interface WorkspaceConversationMessage {
  sender: string
  agent_id?: string
  content: string
}

/** Keeps only user-visible turns when restoring conversational context. */
export function buildWorkspaceConversationContext(
  messages: readonly WorkspaceConversationMessage[]
): string {
  return messages
    .filter(item => item.sender === 'user' || item.sender === 'assistant')
    .slice(-10)
    .map(item => `${item.sender === 'user' ? 'USUÁRIO' : 'VIVANT'}: ${String(item.content || '').slice(0, 1200)}`)
    .join('\n')
    .slice(-7000)
}

export type TaskStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'cancelled'

export class WorkspaceStore {
  private db: DatabaseSync

  constructor(path = join(process.cwd(), 'data', 'vivant.sqlite')) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true })
    }

    this.db = new DatabaseSync(path)

    this.db.exec(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        original_message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1))
      );

      CREATE TABLE IF NOT EXISTS workspace_messages (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        sender TEXT NOT NULL,
        agent_id TEXT,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
          ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_tasks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
          ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workspace_decisions (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        decision TEXT NOT NULL,
        rationale TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
          ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_workspace
        ON workspace_messages(workspace_id, created_at);

      CREATE INDEX IF NOT EXISTS idx_tasks_workspace
        ON workspace_tasks(workspace_id, created_at);

      CREATE INDEX IF NOT EXISTS idx_decisions_workspace
        ON workspace_decisions(workspace_id, created_at);
    `)

    const workspaceColumns = this.db.prepare('PRAGMA table_info(workspaces)').all() as Array<{ name: string }>
    if (!workspaceColumns.some(column => column.name === 'pinned')) {
      this.db.exec('ALTER TABLE workspaces ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1))')
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workspace_plans (
        workspace_id TEXT PRIMARY KEY,
        complexity TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        reasoning TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
          ON DELETE CASCADE
      );
    `)

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workspace_artifacts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        content BLOB NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
          ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_artifacts_workspace
        ON workspace_artifacts(workspace_id, created_at);
    `)

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workspace_tool_calls (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        status TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id)
          ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tool_calls_workspace
        ON workspace_tool_calls(workspace_id, created_at);
    `)
  }

  createWorkspace(message: string): string {
    const id = randomUUID()
    const now = new Date().toISOString()

    this.db.prepare(`
      INSERT INTO workspaces
        (id, original_message, status, created_at, updated_at)
      VALUES (?, ?, 'active', ?, ?)
    `).run(id, message, now, now)

    return id
  }

  savePlan(
    workspaceId: string,
    complexity: string,
    plan: unknown,
    reasoning: string
  ): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO workspace_plans
        (workspace_id, complexity, plan_json, reasoning, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      workspaceId,
      complexity,
      JSON.stringify(plan),
      reasoning,
      new Date().toISOString()
    )

    this.touch(workspaceId)
  }

  addMessage(
    workspaceId: string,
    sender: string,
    content: string,
    agentId: string | null = null
  ): void {
    this.db.prepare(`
      INSERT INTO workspace_messages
        (id, workspace_id, sender, agent_id, content, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      workspaceId,
      sender,
      agentId,
      content,
      new Date().toISOString()
    )

    this.touch(workspaceId)
  }

  createTask(
    workspaceId: string,
    agentId: string,
    description: string
  ): string {
    const id = randomUUID()
    const now = new Date().toISOString()

    this.db.prepare(`
      INSERT INTO workspace_tasks
        (id, workspace_id, agent_id, description, status,
         created_at, updated_at)
      VALUES (?, ?, ?, ?, 'pending', ?, ?)
    `).run(id, workspaceId, agentId, description, now, now)

    return id
  }

  updateTask(
    taskId: string,
    status: TaskStatus,
    result: string | null = null,
    error: string | null = null
  ): void {
    this.db.prepare(`
      UPDATE workspace_tasks
      SET status = ?, result = ?, error = ?, updated_at = ?
      WHERE id = ?
    `).run(status, result, error, new Date().toISOString(), taskId)
  }

  addToolCall(
    workspaceId: string,
    agentId: string,
    toolName: string,
    status: 'success' | 'failed',
    durationMs: number,
    error: string | null = null
  ): void {
    this.db.prepare(`
      INSERT INTO workspace_tool_calls
        (id, workspace_id, agent_id, tool_name, status,
         duration_ms, error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(), workspaceId, agentId, toolName, status,
      Math.max(0, Math.floor(durationMs)), error,
      new Date().toISOString()
    )
    this.touch(workspaceId)
  }

  createArtifact(
    workspaceId: string,
    filename: string,
    mimeType: string,
    content: Uint8Array
  ) {
    const workspace = this.db.prepare(
      'SELECT id FROM workspaces WHERE id = ?'
    ).get(workspaceId)
    if (!workspace) throw new Error('Conversa não encontrada para armazenar o arquivo.')
    if (!filename || filename.length > 160 ||
        /[\\/\r\n\u0000]/.test(filename) ||
        !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mimeType) ||
        !content.length || content.length > 30 * 1024 * 1024) {
      throw new Error('Metadados ou tamanho do arquivo inválidos.')
    }
    const usage = this.db.prepare(`
      SELECT COUNT(*) AS count, COALESCE(SUM(byte_size), 0) AS bytes
      FROM workspace_artifacts WHERE workspace_id = ?
    `).get(workspaceId) as { count: number; bytes: number }
    if (usage.count >= 50 || usage.bytes + content.length > 100 * 1024 * 1024) {
      throw new Error('A conversa atingiu o limite de 50 arquivos ou 100 MB de anexos.')
    }
    const id = randomUUID()
    const createdAt = new Date().toISOString()
    this.db.prepare(`
      INSERT INTO workspace_artifacts
        (id, workspace_id, filename, mime_type, byte_size, content, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, workspaceId, filename, mimeType, content.length, Buffer.from(content), createdAt)
    this.touch(workspaceId)
    return { id, workspaceId, filename, mimeType, bytes: content.length, createdAt }
  }

  getArtifact(workspaceId: string, artifactId: string) {
    const row = this.db.prepare(`
      SELECT id, workspace_id, filename, mime_type, byte_size, content, created_at
      FROM workspace_artifacts WHERE workspace_id = ? AND id = ?
    `).get(workspaceId, artifactId) as {
      id: string
      workspace_id: string
      filename: string
      mime_type: string
      byte_size: number
      content: Uint8Array
      created_at: string
    } | undefined
    if (!row) return null
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      filename: row.filename,
      mimeType: row.mime_type,
      bytes: row.byte_size,
      content: Buffer.from(row.content),
      createdAt: row.created_at
    }
  }

  listArtifacts(workspaceId: string) {
    return this.db.prepare(`
      SELECT id, filename, mime_type AS mimeType, byte_size AS bytes, created_at AS createdAt
      FROM workspace_artifacts WHERE workspace_id = ?
      ORDER BY created_at DESC
    `).all(workspaceId)
  }

  deleteArtifact(workspaceId: string, artifactId: string): boolean {
    const result = this.db.prepare(
      'DELETE FROM workspace_artifacts WHERE workspace_id = ? AND id = ?'
    ).run(workspaceId, artifactId)
    if (result.changes > 0) this.touch(workspaceId)
    return result.changes > 0
  }

  addDecision(
    workspaceId: string,
    decision: string,
    rationale: string | null = null
  ): void {
    this.db.prepare(`
      INSERT INTO workspace_decisions
        (id, workspace_id, decision, rationale, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      workspaceId,
      decision,
      rationale,
      new Date().toISOString()
    )
  }

  completeWorkspace(workspaceId: string): void {
    this.db.prepare(`
      UPDATE workspaces SET status = 'completed', updated_at = ?
      WHERE id = ?
    `).run(new Date().toISOString(), workspaceId)
  }

  cancelWorkspace(workspaceId: string): void {
    const now = new Date().toISOString()
    this.db.prepare(`
      UPDATE workspaces SET status = 'cancelled', updated_at = ?
      WHERE id = ?
    `).run(now, workspaceId)
    this.db.prepare(`
      UPDATE workspace_tasks SET status = 'cancelled', updated_at = ?
      WHERE workspace_id = ? AND status IN ('pending', 'in_progress')
    `).run(now, workspaceId)
  }

  failWorkspace(workspaceId: string): void {
    this.db.prepare(`
      UPDATE workspaces SET status = 'failed', updated_at = ?
      WHERE id = ?
    `).run(new Date().toISOString(), workspaceId)
  }

  listWorkspaces(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('O limite deve estar entre 1 e 100.')
    }
    return this.db.prepare(`
      SELECT id, original_message, status, created_at, updated_at, pinned
      FROM workspaces
      ORDER BY pinned DESC, updated_at DESC, rowid DESC
      LIMIT ?
    `).all(limit)
  }

  setPinned(id: string, pinned: boolean): boolean {
    const result = this.db.prepare(
      'UPDATE workspaces SET pinned = ? WHERE id = ?'
    ).run(pinned ? 1 : 0, id)
    return result.changes > 0
  }

  deleteWorkspace(id: string): boolean {
    const result = this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(id)
    return result.changes > 0
  }

  getWorkspace(id: string) {
    const workspace = this.db.prepare(
      'SELECT * FROM workspaces WHERE id = ?'
    ).get(id)

    if (!workspace) return null

    return {
      workspace,
      plan: this.db.prepare(`
        SELECT * FROM workspace_plans WHERE workspace_id = ?
      `).get(id) || null,
      messages: this.db.prepare(`
        SELECT * FROM workspace_messages
        WHERE workspace_id = ? ORDER BY created_at, rowid
      `).all(id),
      tasks: this.db.prepare(`
        SELECT * FROM workspace_tasks
        WHERE workspace_id = ? ORDER BY created_at
      `).all(id),
      decisions: this.db.prepare(`
        SELECT * FROM workspace_decisions
        WHERE workspace_id = ? ORDER BY created_at
      `).all(id),
      toolCalls: this.db.prepare(`
        SELECT * FROM workspace_tool_calls
        WHERE workspace_id = ? ORDER BY created_at
      `).all(id),
      artifacts: this.listArtifacts(id)
    }
  }

  close(): void {
    this.db.close()
  }

  private touch(workspaceId: string): void {
    this.db.prepare(`
      UPDATE workspaces SET updated_at = ? WHERE id = ?
    `).run(new Date().toISOString(), workspaceId)
  }
}

let instance: WorkspaceStore | undefined

export function getWorkspaceStore(): WorkspaceStore {
  instance ??= new WorkspaceStore()
  return instance
}
