import type { MemoryStore, MemoryRecord } from './store.js'

export type MemoryConsolidationResult =
  | { saved: true; memoryId: string; reason: 'explicit_durable_statement' }
  | { saved: false; updated: true; memoryId: string; reason: 'explicit_update' }
  | { saved: false; reviewRequired: true; reviewId: string; reason: 'possible_conflict' }
  | { saved: false; reason: 'not_explicit' | 'sensitive_or_secret' | 'duplicate' }

interface Candidate {
  content: string
  kind: 'semantic' | 'procedural'
  title: string
  tags: string[]
  explicitUpdate: boolean
}

const MAX_MEMORY_LENGTH = 500
const BLOCKED_CONTENT = /\b(?:senha|password|passphrase|api key|token|secret|segredo|cpf|cnpj|rg|documento|passaporte|identidade|nome completo|data de nascimento|nascimento|cartao|numero do cartao|conta bancaria|chave pix|endereco|localizacao|telefone|celular|e mail|email|diagnostico|doenca|medicamento|remedio|tratamento|peso|altura|idade|religiao|orientacao sexual|vida sexual|partido politico)\b/i
const UPDATE_PREFIX = /^(?:(?:na verdade|corrigindo|atualize|atualizar memoria|mudei de ideia|isso mudou|agora),?\s*)/i

const EXPLICIT_PATTERNS: Array<{
  pattern: RegExp
  kind: Candidate['kind']
  tag: string
}> = [
  { pattern: /^(?:por favor\s*)?(?:lembre se de que|lembre que|guarde que|salve na memoria que)\s+(.+)$/i, kind: 'semantic', tag: 'explicit-memory' },
  { pattern: /^(?:daqui pra frente|daqui em diante|a partir de agora),?\s+(.+)$/i, kind: 'procedural', tag: 'standing-instruction' },
  { pattern: /^(?:minha preferencia e|eu prefiro|prefiro)\s+(.+)$/i, kind: 'semantic', tag: 'preference' },
  { pattern: /^(?:meu projeto|estou desenvolvendo|estou trabalhando no projeto)\s+(.+)$/i, kind: 'semantic', tag: 'project-context' },
  { pattern: /^(?:sempre|nunca)\s+(?:responda|use|explique|escreva|faca|fale|evite|inclua|mostre|considere|mencione|chame|trate)\b(.+)$/i, kind: 'procedural', tag: 'standing-instruction' }
]

function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function tokens(value: string): Set<string> {
  const ignored = new Set(['prefiro','minha','meu','minhas','meus','eu','que','para','com','sem','uma','umas','uns','dos','das','de','do','da','e','o','a','verdade','corrigindo','atualize','atualizar','memoria','agora','mudei','ideia','isso','mudou'])
  return new Set(normalize(value).split(/\s+/).filter(token => token.length > 2 && !ignored.has(token)))
}

function related(a: string, b: string): boolean {
  const left = tokens(a)
  const right = tokens(b)
  if (!left.size || !right.size) return false
  const overlap = [...left].filter(token => right.has(token)).length
  const smaller = Math.min(left.size, right.size)
  return overlap >= 1 && overlap / smaller >= 0.3
}

function stronglyRelated(a: string, b: string): boolean {
  const left = tokens(a)
  const right = tokens(b)
  const overlap = [...left].filter(token => right.has(token)).length
  const smaller = Math.min(left.size, right.size)
  // A single shared generic topic word is insufficient for automatic replacement.
  return smaller <= 2 ? overlap >= 1 : overlap >= 2 && overlap / smaller >= 0.5
}

function extractCandidate(message: string): Candidate | null {
  const original = message.trim().replace(/\s+/g, ' ')
  if (!original || original.length > MAX_MEMORY_LENGTH || BLOCKED_CONTENT.test(normalize(original))) return null

  const explicitUpdate = UPDATE_PREFIX.test(normalize(original))
  const normalized = normalize(original).replace(UPDATE_PREFIX, '')
  for (const rule of EXPLICIT_PATTERNS) {
    const match = normalized.match(rule.pattern)
    const detail = match?.[1]?.trim()
    if (!detail || detail.length < 8) continue
    return {
      content: original,
      kind: rule.kind,
      title: original.length > 90 ? original.slice(0, 87).trimEnd() + '...' : original,
      tags: ['automatic', rule.tag],
      explicitUpdate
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
  const existing = store.list({ scope: 'global', status: 'active', limit: 200 })
  const duplicate = existing.find((memory: MemoryRecord) =>
    normalize(memory.content) === target
  )
  if (duplicate) return { saved: false, reason: 'duplicate' }

  const relatedMemories = existing.filter((memory: MemoryRecord) =>
    memory.kind === candidate.kind &&
    JSON.parse(memory.tags_json).some((tag: string) => candidate.tags.includes(tag)) &&
    related(memory.content, candidate.content)
  )

  if (
    relatedMemories.length === 1 &&
    candidate.explicitUpdate &&
    stronglyRelated(relatedMemories[0].content, candidate.content)
  ) {
    const updated = store.update(relatedMemories[0].id, {
      title: candidate.title,
      content: candidate.content,
      kind: candidate.kind,
      confidence: 0.95,
      tags: candidate.tags
    })
    return { saved: false, updated: true, memoryId: updated.id, reason: 'explicit_update' }
  }

  if (relatedMemories.length > 0) {
    const pendingReviews = store.listReviews('pending', 200) as Array<{
      id: string
      content: string
    }>
    const pendingDuplicate = pendingReviews.find(review =>
      normalize(review.content) === target
    )
    if (pendingDuplicate) {
      return {
        saved: false,
        reviewRequired: true,
        reviewId: pendingDuplicate.id,
        reason: 'possible_conflict'
      }
    }

    const reviewId = store.createReview({
      title: candidate.title,
      content: candidate.content,
      kind: candidate.kind,
      tags: candidate.tags,
      conflictingMemoryId: relatedMemories.length === 1 ? relatedMemories[0].id : null,
      conflictingMemoryUpdatedAt: relatedMemories.length === 1 ? relatedMemories[0].updated_at : null,
      reason: relatedMemories.length > 1
        ? 'Mais de uma memória semelhante foi encontrada.'
        : candidate.explicitUpdate
          ? 'Atualização explícita requer confirmação.'
          : 'Possível contradição com memória existente.'
    })
    return { saved: false, reviewRequired: true, reviewId, reason: 'possible_conflict' }
  }

  const saved = store.create({
    title: candidate.title,
    content: candidate.content,
    kind: candidate.kind,
    scope: 'global',
    sourceType: 'explicit_conversation',
    confidence: 0.95,
    tags: candidate.tags
  })
  return { saved: true, memoryId: saved.id, reason: 'explicit_durable_statement' }
}
