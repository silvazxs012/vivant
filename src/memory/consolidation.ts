import type { MemoryStore, MemoryRecord } from './store.js'

export type MemoryConsolidationResult =
  | { saved: true; memoryId: string; reason: 'explicit_durable_statement' }
  | { saved: false; reason: 'not_explicit' | 'sensitive_or_secret' | 'duplicate' }

interface Candidate {
  content: string
  kind: 'semantic' | 'procedural'
  title: string
  tags: string[]
}

const MAX_MEMORY_LENGTH = 500

// Normalize accents before matching so Portuguese statements work with or without them.
const EXPLICIT_PATTERNS: Array<{
  pattern: RegExp
  kind: Candidate['kind']
  tag: string
}> = [
  { pattern: /^(?:por favor\s*)?(?:lembre-se de que|lembre que|guarde que|salve na memoria que)\s+(.+)$/i, kind: 'semantic', tag: 'explicit-memory' },
  { pattern: /^(?:daqui pra frente|daqui em diante|a partir de agora),?\s+(.+)$/i, kind: 'procedural', tag: 'standing-instruction' },
  { pattern: /^(?:minha preferencia e|eu prefiro|prefiro)\s+(.+)$/i, kind: 'semantic', tag: 'preference' },
  { pattern: /^(?:meu projeto|estou desenvolvendo|estou trabalhando no projeto)\s+(.+)$/i, kind: 'semantic', tag: 'project-context' },
  { pattern: /^(?:sempre|nunca)\s+(?:responda|use|explique|escreva|faca|fale|evite|inclua|mostre|considere|mencione|chame|trate)\b(.+)$/i, kind: 'procedural', tag: 'standing-instruction' }
]

// Exclude credentials, direct identifiers, and sensitive personal categories.
const BLOCKED_CONTENT = /\b(?:senha|password|passphrase|api key|token|secret|segredo|cpf|cnpj|rg|documento|cartao|numero do cartao|chave pix|endereco residencial|telefone|email|diagnostico|doenca|medicamento|remedio|tratamento|peso|altura|idade|religiao|orientacao sexual|vida sexual|partido politico)\b/i

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function extractCandidate(message: string): Candidate | null {
  const original = message.trim().replace(/\s+/g, ' ')
  const normalized = normalize(original)

  if (!original || original.length > MAX_MEMORY_LENGTH || BLOCKED_CONTENT.test(normalized)) {
    return null
  }

  for (const rule of EXPLICIT_PATTERNS) {
    const match = normalized.match(rule.pattern)
    const detail = match?.[1]?.trim()
    if (!detail || detail.length < 8) continue

    return {
      content: original,
      kind: rule.kind,
      title: original.length > 90
        ? original.slice(0, 87).trimEnd() + '...'
        : original,
      tags: ['automatic', rule.tag]
    }
  }

  return null
}

export function consolidateConversationMemory(
  store: MemoryStore,
  message: string
): MemoryConsolidationResult {
  const trimmed = message.trim()

  if (BLOCKED_CONTENT.test(normalize(trimmed))) {
    return { saved: false, reason: 'sensitive_or_secret' }
  }

  const candidate = extractCandidate(trimmed)
  if (!candidate) return { saved: false, reason: 'not_explicit' }

  const target = normalize(candidate.content)
  const existing = store.search(candidate.content, { scope: 'global', limit: 20 })
  const duplicate = existing.some((memory: MemoryRecord) =>
    normalize(memory.content) === target
  )

  if (duplicate) return { saved: false, reason: 'duplicate' }

  const saved = store.create({
    title: candidate.title,
    content: candidate.content,
    kind: candidate.kind,
    scope: 'global',
    sourceType: 'explicit_conversation',
    confidence: 0.95,
    tags: candidate.tags
  })

  return {
    saved: true,
    memoryId: saved.id,
    reason: 'explicit_durable_statement'
  }
}
