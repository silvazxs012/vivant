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

// A deliberately conservative allowlist: ordinary conversation is not memory.
const EXPLICIT_PATTERNS: Array<{
  pattern: RegExp
  kind: Candidate['kind']
  tag: string
}> = [
  { pattern: /^(?:por favor,?\s*)?(?:lembre-se de que|lembre que|guarde que|salve na memoria que)\s+(.+)$/i, kind: 'semantic', tag: 'explicit-memory' },
  { pattern: /^(?:daqui pra frente|daqui em diante|a partir de agora),?\s+(.+)$/i, kind: 'procedural', tag: 'standing-instruction' },
  { pattern: /^(?:minha preferencia e|eu prefiro|prefiro)\s+(.+)$/i, kind: 'semantic', tag: 'preference' },
  { pattern: /^(?:meu projeto|estou desenvolvendo|estou trabalhando no projeto)\s+(.+)$/i, kind: 'semantic', tag: 'project-context' },
  { pattern: /^(?:sempre|nunca)\s+(.+)$/i, kind: 'procedural', tag: 'standing-instruction' }
]

// Do not turn credentials, identifying data, or sensitive personal details into memory.
const BLOCKED_CONTENT = /\b(?:senha|password|passphrase|api[\s_-]?key|token|secret|segredo|cpf|cnpj|rg|documento|cartao|cartão|numero do cartao|número do cartão|chave pix|pix|endereco residencial|endereço residencial|telefone|email|e-mail|diagnostico|diagnóstico|doenca|doença|medicamento|remedio|remédio|tratamento|peso|altura|idade|religiao|religião|orientacao sexual|orientação sexual|vida sexual|partido politico|partido político)\b/i

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function extractCandidate(message: string): Candidate | null {
  const normalized = message.trim().replace(/\s+/g, ' ')
  if (!normalized || normalized.length > 20000 || BLOCKED_CONTENT.test(normalize(normalized))) {
    return null
  }

  for (const rule of EXPLICIT_PATTERNS) {
    const match = normalized.match(rule.pattern)
    const detail = match?.[1]?.trim().replace(/[.!?]+$/, '').trim()
    if (!detail || detail.length < 8 || detail.length > MAX_MEMORY_LENGTH) continue

    const content = normalized.endsWith(detail)
      ? normalized
      : normalized.slice(0, normalized.length - (match?.[0].length ?? 0)) + detail

    const safeContent = content.trim().slice(0, MAX_MEMORY_LENGTH)
    return {
      content: safeContent,
      kind: rule.kind,
      title: safeContent.length > 90
        ? safeContent.slice(0, 87).trimEnd() + '...'
        : safeContent,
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
