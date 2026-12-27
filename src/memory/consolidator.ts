import { randomUUID } from 'node:crypto'
import type { CreateMemoryInput, MemoryRecord, MemoryScope } from './store.js'
import { MemoryStore } from './store.js'
import { MemoryMarkdown } from './markdown.js'

export interface MemoryCandidateInput extends CreateMemoryInput {}

export interface MemoryReviewCandidate {
  id: string
  title: string
  kind: MemoryRecord['kind']
  scope: MemoryScope
  scope_id: string | null
  confidence: number
  exactDuplicate: boolean
}

export interface MemoryProposal {
  id: string
  candidate: MemoryCandidateInput
  reviewCandidates: MemoryReviewCandidate[]
  exactDuplicateId: string | null
  requiresHumanReview: boolean
  createdAt: string
}

export interface AcceptedMemory {
  memory: MemoryRecord
  markdownPath: string | null
  markdownSynced: boolean
}

function normalize(value: string): string {
  return value.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function searchTerms(value: string): string {
  return value.split(/\s+/)
    .map(token => token.replace(/[^\p{L}\p{N}_-]/gu, ''))
    .filter(token => token.length > 1)
    .slice(0, 5)
    .join(' ')
}

/**
 * Propostas são temporárias e não persistidas.
 * Uma memória só é criada após aprovação explícita.
 */
export class MemoryConsolidator {
  private pending = new Map<string, MemoryProposal>()

  constructor(
    private readonly store: MemoryStore,
    private readonly markdown: MemoryMarkdown = new MemoryMarkdown(store)
  ) {}

  propose(input: MemoryCandidateInput): MemoryProposal {
    if (!input || typeof input.title !== 'string' ||
        typeof input.content !== 'string') {
      throw new Error('Candidato de memória inválido.')
    }

    const title = input.title.trim()
    const content = input.content.trim()

    if (!title || title.length > 300 ||
        !content || content.length > 30000) {
      throw new Error('Título ou conteúdo do candidato inválido.')
    }

    const scope = input.scope ?? 'global'
    const scopeId = input.scopeId ?? null

    if (
      (scope === 'global' && scopeId !== null) ||
      (scope !== 'global' &&
        (!scopeId || !/^[a-zA-Z0-9._:-]{1,160}$/.test(scopeId)))
    ) {
      throw new Error('Identificador de escopo inválido.')
    }

    const searchOptions = {
      scope,
      ...(scopeId ? { scopeId } : {}),
      limit: 20
    }

    const matches = new Map<string, MemoryRecord>()

    const queries = new Set(
      [title, content]
        .flatMap(value => searchTerms(value).split(/\s+/))
        .filter(token => token.length > 1)
    )

    // Busca cada termo separadamente para encontrar conteúdos relacionados
    // mesmo quando não compartilham todas as palavras da proposta.
    for (const query of queries) {
      for (const item of this.store.search(query, searchOptions)) {
        matches.set(item.id, item)
      }
    }

    const exact = [...matches.values()].find(item =>
      normalize(item.title) === normalize(title) &&
      normalize(item.content) === normalize(content)
    ) ?? null

    const reviewCandidates = [...matches.values()]
      .slice(0, 10)
      .map(item => ({
        id: item.id,
        title: item.title,
        kind: item.kind,
        scope: item.scope,
        scope_id: item.scope_id,
        confidence: item.confidence,
        exactDuplicate: item.id === exact?.id
      }))

    const proposal: MemoryProposal = {
      id: randomUUID(),
      candidate: {
        ...input,
        title,
        content,
        scope,
        scopeId
      },
      reviewCandidates,
      exactDuplicateId: exact?.id ?? null,
      requiresHumanReview: reviewCandidates.length > 0,
      createdAt: new Date().toISOString()
    }

    this.pending.set(proposal.id, proposal)
    return proposal
  }

  private findCurrentExactDuplicate(
    candidate: MemoryCandidateInput
  ): MemoryRecord | null {
    const scope = candidate.scope ?? 'global'
    const scopeId = candidate.scopeId ?? null

    const options = {
      scope,
      ...(scopeId ? { scopeId } : {}),
      limit: 20
    }

    const queries = new Set(
      [candidate.title, candidate.content]
        .flatMap(value => searchTerms(value).split(/\s+/))
        .filter(token => token.length > 1)
    )

    const matches = new Map<string, MemoryRecord>()

    for (const query of queries) {
      for (const memory of this.store.search(query, options)) {
        matches.set(memory.id, memory)
      }
    }

    return [...matches.values()].find(memory =>
      normalize(memory.title) === normalize(candidate.title) &&
      normalize(memory.content) === normalize(candidate.content)
    ) ?? null
  }

  accept(proposalId: string, approved: boolean): AcceptedMemory {
    if (approved !== true) {
      throw new Error(
        'Aprovação explícita é obrigatória para gravar uma memória.'
      )
    }

    const proposal = this.pending.get(proposalId)

    if (!proposal) {
      throw new Error('Proposta inexistente ou já processada.')
    }

    if (
      proposal.exactDuplicateId ||
      this.findCurrentExactDuplicate(proposal.candidate)
    ) {
      throw new Error(
        'Candidato duplicado: a memória existente deve ser reutilizada.'
      )
    }

    const memory = this.store.create(proposal.candidate)
    this.pending.delete(proposalId)

    try {
      return {
        memory,
        markdownPath: this.markdown.sync(memory.id),
        markdownSynced: true
      }
    } catch {
      // SQLite é a fonte oficial; Markdown pode ser sincronizado depois.
      return {
        memory,
        markdownPath: null,
        markdownSynced: false
      }
    }
  }

  reject(proposalId: string): boolean {
    return this.pending.delete(proposalId)
  }

  getPendingCount(): number {
    return this.pending.size
  }
}
