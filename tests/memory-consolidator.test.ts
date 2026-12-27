import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryStore } from '../src/memory/store.js'
import { MemoryMarkdown } from '../src/memory/markdown.js'
import { MemoryConsolidator } from '../src/memory/consolidator.js'

function setup() {
  const store = new MemoryStore(':memory:')
  const dir = mkdtempSync(join(tmpdir(), 'vivant-consolidator-'))
  const markdown = new MemoryMarkdown(store, dir)
  const consolidator = new MemoryConsolidator(store, markdown)

  return {
    store,
    consolidator,
    close() {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

test('propor candidato não grava memória antes da aprovação', () => {
  const ctx = setup()
  try {
    const proposal = ctx.consolidator.propose({
      title: 'Política de retenção',
      content: 'A retenção padrão é de trinta dias.',
      kind: 'semantic'
    })

    assert.equal(ctx.store.search('retenção padrão').length, 0)
    assert.equal(ctx.consolidator.getPendingCount(), 1)
    assert.equal(proposal.requiresHumanReview, false)
  } finally {
    ctx.close()
  }
})

test('exige aprovação explícita', () => {
  const ctx = setup()
  try {
    const proposal = ctx.consolidator.propose({
      title: 'Regra de exemplo',
      content: 'Conteúdo de exemplo.',
      kind: 'procedural'
    })

    assert.throws(
      () => ctx.consolidator.accept(proposal.id, false),
      /Aprovação explícita/
    )
    assert.equal(ctx.store.search('conteúdo exemplo').length, 0)
  } finally {
    ctx.close()
  }
})

test('aceitação grava no SQLite e sincroniza Markdown', () => {
  const ctx = setup()
  try {
    const proposal = ctx.consolidator.propose({
      title: 'Fluxo de revisão',
      content: 'Toda proposta precisa de aprovação humana.',
      kind: 'procedural',
      sourceType: 'reviewed_candidate',
      sourceRef: 'workspace:test',
      confidence: 0.9
    })

    const result = ctx.consolidator.accept(proposal.id, true)

    assert.equal(
      ctx.store.get(result.memory.id)?.content,
      'Toda proposta precisa de aprovação humana.'
    )
    assert.equal(result.markdownSynced, true)
    assert.ok(result.markdownPath?.endsWith(`${result.memory.id}.md`))
    assert.equal(ctx.consolidator.getPendingCount(), 0)
  } finally {
    ctx.close()
  }
})

test('detecta duplicata exata e impede nova gravação', () => {
  const ctx = setup()
  try {
    ctx.store.create({
      title: 'VIVANT Workspace',
      content: 'O workspace guarda o histórico compartilhado.',
      kind: 'semantic'
    })

    const proposal = ctx.consolidator.propose({
      title: 'VIVANT Workspace',
      content: 'O workspace guarda o histórico compartilhado.',
      kind: 'semantic'
    })

    assert.ok(proposal.exactDuplicateId)
    assert.throws(
      () => ctx.consolidator.accept(proposal.id, true),
      /duplicado/
    )
    assert.equal(
      ctx.store.search('workspace histórico compartilhado').length,
      1
    )
  } finally {
    ctx.close()
  }
})

test('marca registros relacionados para revisão humana', () => {
  const ctx = setup()
  try {
    ctx.store.create({
      title: 'Política de retenção',
      content: 'A retenção de dados é de trinta dias.',
      kind: 'semantic'
    })

    const proposal = ctx.consolidator.propose({
      title: 'Prazo de retenção',
      content: 'O prazo de retenção dos registros é de sessenta dias.',
      kind: 'semantic'
    })

    assert.equal(proposal.requiresHumanReview, true)
    assert.ok(proposal.reviewCandidates.length > 0)
    assert.equal(proposal.exactDuplicateId, null)
  } finally {
    ctx.close()
  }
})

test('isola a busca de duplicatas por escopo', () => {
  const ctx = setup()
  try {
    ctx.store.create({
      title: 'Configuração do agente',
      content: 'O agente research usa busca web.',
      kind: 'semantic',
      scope: 'agent',
      scopeId: 'research'
    })

    const proposal = ctx.consolidator.propose({
      title: 'Configuração do agente',
      content: 'O agente research usa busca web.',
      kind: 'semantic',
      scope: 'agent',
      scopeId: 'programming'
    })

    assert.equal(proposal.exactDuplicateId, null)
    assert.equal(proposal.reviewCandidates.length, 0)
  } finally {
    ctx.close()
  }
})

test('rejeitar proposta remove a pendência sem gravar memória', () => {
  const ctx = setup()
  try {
    const proposal = ctx.consolidator.propose({
      title: 'Temporária',
      content: 'Não será persistida.',
      kind: 'episodic'
    })

    assert.equal(ctx.consolidator.reject(proposal.id), true)
    assert.equal(ctx.consolidator.reject(proposal.id), false)
    assert.equal(ctx.store.search('persistida').length, 0)
  } finally {
    ctx.close()
  }
})

test('bloqueia duplicata criada depois da proposta', () => {
  const ctx = setup()

  try {
    const proposal = ctx.consolidator.propose({
      title: 'Regra concorrente',
      content: 'Esta regra foi proposta antes da gravação.',
      kind: 'semantic'
    })

    ctx.store.create({
      title: 'Regra concorrente',
      content: 'Esta regra foi proposta antes da gravação.',
      kind: 'semantic'
    })

    assert.throws(
      () => ctx.consolidator.accept(proposal.id, true),
      /duplicado/
    )

    assert.equal(
      ctx.store.search('regra concorrente').length,
      1
    )
  } finally {
    ctx.close()
  }
})
