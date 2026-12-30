import { Hono, type Context, type Next } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { bodyLimit } from 'hono/body-limit'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { AGENTS } from './agents/catalog.js'
import { runOrchestration } from './orchestrator/index.js'
import {
  createProvidersFromEnv,
  getProviderStatus
} from './providers/registry.js'
import { getWorkspaceStore } from './workspace/store.js'
import { MemoryRetriever } from './memory/retrieval.js'
import { getMemoryStore } from './memory/store.js'
import { getImprovementStore, type ImprovementReviewStatus } from './improvement/store.js'
import { getTaskOutcomeStore } from './improvement/outcomes.js'
import { getProviderHealthRegistry } from './providers/health.js'
import { listAdaptiveGenerationProfiles } from './intelligence/generation-config.js'
import type { ImprovementMetrics } from './improvement/evaluation.js'
import { consolidateConversationMemory, type MemoryConsolidationResult } from './memory/consolidation.js'
import {
  getGitHubAppStatus,
  listGitHubAppRepositories,
  getSelectedGitHubRepositoryIds,
  saveGitHubRepositorySelection,
  discoverSelectedGitHubSkills,
  fetchSelectedGitHubSkillFiles
} from './github/app.js'
import { skillManager } from './skills/manager.js'
import { inspectSkillDocuments } from './skills/security.js'
import { extractSkillArchive } from './skills/archive.js'
import { discoverPublicSkills, validateSkillSearchQuery } from './skills/discovery.js'
import { analyzeMedia, generateImage, editImage, validateMediaFile } from './media/service.js'
import { editVideo, generateVideo } from './media/video.js'
import { createDocument } from './documents/service.js'
import { generateVoice } from './media/voice.js'
import { editAudio } from './media/audio-edit.js'
import { createArtifactDownloadUrl, verifyArtifactDownloadToken } from './artifacts/links.js'
import { runBenchmarks } from './improvement/benchmarks.js'
import { getBenchmarkStore } from './improvement/benchmark-store.js'
import { getCapabilityCatalog } from './capabilities/catalog.js'

export const app = new Hono()

async function installSkillWithAutomaticSafety(
  installed: Awaited<ReturnType<typeof skillManager.createFromContent>>
) {
  const documents = await skillManager.getDocuments(installed.id)
  const security = inspectSkillDocuments({
    'SKILL.md': documents.manifest,
    'linked-references.md': documents.references
  })
  const autoEnabled = security.riskLevel === 'no_known_signals' &&
    installed.compatible !== false

  if (autoEnabled) await skillManager.enable(installed.id)
  else await skillManager.disable(installed.id)

  return {
    installed: { ...installed, enabled: autoEnabled },
    security,
    autoEnabled
  }
}

// Interface web: assets estáticos e workspace em /app.
app.use('/public/*', serveStatic({ root: './' }))
app.get('/app', serveStatic({ path: './public/app.html' }))

// Limita o corpo antes de interpretar JSON para evitar requisições excessivas.
app.use('/api/chat', bodyLimit({
  maxSize: 64 * 1024,
  onError: c => c.json({ error: 'Corpo da requisição muito grande.' }, 413)
}))

// Instalações limitadas ao loopback são locais e não exigem chave no navegador.
// Instâncias expostas na rede continuam protegidas por VIVANT_API_KEY.
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost'])
function isTrustedLocalRequest(c: Context): boolean {
  const bindHost = (process.env.HOST?.trim() || '127.0.0.1').toLowerCase()
  let requestHost = ''
  try { requestHost = new URL(c.req.url).hostname.toLowerCase() } catch { return false }
  if (!LOOPBACK_HOSTS.has(bindHost) || !LOOPBACK_HOSTS.has(requestHost)) return false

  // O navegador marca fetches same-origin. Isso evita transformar uma página
  // externa em origem confiável para chamadas administrativas a localhost.
  if (c.req.header('sec-fetch-site')?.toLowerCase() === 'same-origin') return true
  const origin = c.req.header('origin')
  if (!origin) return false
  try { return new URL(origin).hostname.toLowerCase() === requestHost } catch { return false }
}

app.use('/api/chat', async (c, next) => {
  const expected = process.env.VIVANT_API_KEY?.trim()
  if (!expected || isTrustedLocalRequest(c)) return next()

  const authorization = c.req.header('Authorization') || ''
  const provided = authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : ''
  const actualBuffer = Buffer.from(provided)
  const expectedBuffer = Buffer.from(expected)

  if (
    !provided ||
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return c.json({ error: 'Não autorizado.' }, 401)
  }

  await next()
})

app.get('/', (c) => {
  return c.json({
    name: 'VIVANT',
    version: '0.4.0',
    status: 'operational',
    architecture: 'multi-agent',
    workspace: 'sqlite'
  })
})

// Memory administration is always protected, even when chat auth is optional.
const memoryManagementAuth = async (c: Context, next: Next) => {
  if (isTrustedLocalRequest(c)) return next()
  const expected = process.env.VIVANT_API_KEY?.trim() || ''
  if (expected.length < 32) {
    return c.json({ error: 'Gestão de memória desativada: configure VIVANT_API_KEY com pelo menos 32 caracteres.' }, 503)
  }
  const authorization = c.req.header('Authorization') || ''
  const provided = authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : ''
  const actual = Buffer.from(provided)
  const secret = Buffer.from(expected)
  if (!provided || actual.length !== secret.length || !timingSafeEqual(actual, secret)) {
    return c.json({ error: 'Não autorizado.' }, 401)
  }
  await next()
}

app.use('/api/memories', memoryManagementAuth)
app.use('/api/memories/*', memoryManagementAuth)
app.use('/api/memories/*', bodyLimit({
  maxSize: 32 * 1024,
  onError: c => c.json({ error: 'Corpo da requisição muito grande.' }, 413)
}))

app.get('/api/memories', (c) => {
  try {
    const store = getMemoryStore()
    const query = c.req.query('q')?.trim()
    const rawLimit = Number(c.req.query('limit') || 50)
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 200) {
      return c.json({ error: 'limit deve estar entre 1 e 200.' }, 400)
    }
    const memories = query
      ? store.search(query, { scope: 'global', limit: Math.min(rawLimit, 50) })
      : store.list({ scope: 'global', status: 'active', limit: rawLimit })
    return c.json({ memories, count: memories.length })
  } catch {
    return c.json({ error: 'Não foi possível consultar as memórias.' }, 400)
  }
})

app.get('/api/memories/reviews', (c) => {
  try {
    const status = c.req.query('status') || 'pending'
    if (!['pending', 'resolved', 'rejected'].includes(status)) {
      return c.json({ error: 'Status de revisão inválido.' }, 400)
    }
    const limit = Number(c.req.query('limit') || 50)
    return c.json({
      reviews: getMemoryStore().listReviews(status as 'pending' | 'resolved' | 'rejected', limit)
    })
  } catch {
    return c.json({ error: 'Não foi possível consultar as revisões.' }, 400)
  }
})

app.post('/api/memories/reviews/:id/resolve', async (c) => {
  let body: { action?: unknown }
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'O corpo deve ser um objeto JSON.' }, 400)
  }
  if (body.action !== 'accept' && body.action !== 'reject') {
    return c.json({ error: 'Ação deve ser accept ou reject.' }, 400)
  }
  try {
    const memory = getMemoryStore().resolveReview(c.req.param('id'), body.action)
    return c.json({ resolved: true, memory })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    return c.json({ error: message || 'Não foi possível resolver a revisão.' },
      message.includes('não encontrada') ? 404 : 400)
  }
})

app.get('/api/memories/:id', (c) => {
  const memory = getMemoryStore().get(c.req.param('id'))
  if (!memory || memory.scope !== 'global') return c.json({ error: 'Memória não encontrada.' }, 404)
  return c.json({ memory, links: getMemoryStore().getLinks(memory.id) })
})

app.patch('/api/memories/:id', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'O corpo deve ser um objeto JSON.' }, 400)
  }
  const allowed = new Set(['title', 'content', 'kind', 'confidence', 'tags'])
  if (Object.keys(body).some(key => !allowed.has(key))) {
    return c.json({ error: 'Campo não permitido.' }, 400)
  }
  try {
    const current = getMemoryStore().get(c.req.param('id'))
    if (!current || current.scope !== 'global') return c.json({ error: 'Memória não encontrada.' }, 404)
    const memory = getMemoryStore().update(current.id, body as {
      title?: string; content?: string;
      kind?: 'episodic' | 'semantic' | 'procedural' | 'relational';
      confidence?: number; tags?: string[]
    })
    return c.json({ memory })
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Dados inválidos.' }, 400)
  }
})

app.post('/api/memories/:id/archive', (c) => {
  const store = getMemoryStore()
  const memory = store.get(c.req.param('id'))
  if (!memory || memory.scope !== 'global') return c.json({ error: 'Memória não encontrada.' }, 404)
  store.archive(memory.id)
  return c.json({ archived: true })
})

app.delete('/api/memories/:id', (c) => {
  const store = getMemoryStore()
  const memory = store.get(c.req.param('id'))
  if (!memory || memory.scope !== 'global') return c.json({ error: 'Memória não encontrada.' }, 404)
  store.delete(memory.id)
  return c.json({ deleted: true })
})

// Improvement evaluation history and human review are protected like memory management.
app.use('/api/improvements', memoryManagementAuth)
app.use('/api/improvements/*', memoryManagementAuth)
app.use('/api/improvements/*', bodyLimit({
  maxSize: 32 * 1024,
  onError: c => c.json({ error: 'Corpo da requisição muito grande.' }, 413)
}))

app.get('/api/improvements', (c) => {
  const rawStatus = c.req.query('status')
  const allowed: ImprovementReviewStatus[] = [
    'pending_review', 'approved', 'rejected', 'not_reviewable'
  ]
  if (rawStatus && !allowed.includes(rawStatus as ImprovementReviewStatus)) {
    return c.json({ error: 'Status de avaliação inválido.' }, 400)
  }

  const limit = Number(c.req.query('limit') || 50)
  try {
    const evaluations = getImprovementStore().list({
      ...(rawStatus ? { status: rawStatus as ImprovementReviewStatus } : {}),
      limit
    })
    return c.json({ evaluations, count: evaluations.length })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível listar avaliações.'
    }, 400)
  }
})

app.post('/api/improvements/evaluations', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'O corpo deve ser um objeto JSON.' }, 400)
  }

  const isObject = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value)

  if (
    typeof body.label !== 'string' ||
    !isObject(body.baseline) ||
    !isObject(body.candidate)
  ) {
    return c.json({
      error: 'Informe label, baseline e candidate como objetos válidos.'
    }, 400)
  }

  try {
    const evaluation = getImprovementStore().createEvaluation(
      body.label,
      body.baseline as unknown as ImprovementMetrics,
      body.candidate as unknown as ImprovementMetrics
    )
    return c.json({ evaluation }, 201)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível avaliar o candidato.'
    }, 400)
  }
})

app.post('/api/improvements/:id/review', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }

  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    (body.action !== 'approve' && body.action !== 'reject')
  ) {
    return c.json({ error: 'Ação deve ser approve ou reject.' }, 400)
  }

  try {
    const evaluation = getImprovementStore().review(
      c.req.param('id'),
      body.action
    )
    return c.json({ evaluation })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const status = message.includes('não encontrada') ? 404 : 409
    return c.json({
      error: message || 'Não foi possível revisar a avaliação.'
    }, status)
  }
})

// Task telemetry stores only operational metadata and explicit user ratings.
app.use('/api/improvements/outcomes', memoryManagementAuth)
app.use('/api/improvements/outcomes/*', memoryManagementAuth)
app.use('/api/improvements/outcomes/*', bodyLimit({
  maxSize: 8 * 1024,
  onError: c => c.json({ error: 'Corpo da requisição muito grande.' }, 413)
}))

app.get('/api/improvements/outcomes', (c) => {
  try {
    const limit = Number(c.req.query('limit') || 50)
    const store = getTaskOutcomeStore()
    return c.json({
      summary: store.summary(),
      outcomes: store.list(limit)
    })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível consultar resultados.'
    }, 400)
  }
})

app.post('/api/improvements/outcomes/:outcomeId/feedback', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      (body.rating !== 1 && body.rating !== 5)) {
    return c.json({ error: 'A avaliação deve ser 1 (não ajudou) ou 5 (ajudou).' }, 400)
  }
  try {
    const outcome = getTaskOutcomeStore().rate(c.req.param('outcomeId'), body.rating)
    return c.json({ outcome })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    return c.json({ error: message || 'Não foi possível salvar a avaliação.' },
      message.includes('não encontrada') ? 404 : 409)
  }
})

// GitHub App integration is read-only and protected by the same local management key.
app.use('/api/github', memoryManagementAuth)
app.use('/api/github/*', memoryManagementAuth)
app.use('/api/github/*', bodyLimit({
  maxSize: 8 * 1024,
  onError: c => c.json({ error: 'Corpo da requisição muito grande.' }, 413)
}))

app.get('/api/github/status', async (c) => {
  return c.json({
    ...getGitHubAppStatus(),
    selectedRepositoryIds: await getSelectedGitHubRepositoryIds()
  })
})

app.get('/api/github/repositories', async (c) => {
  try {
    const [repositories, selectedRepositoryIds] = await Promise.all([
      listGitHubAppRepositories(),
      getSelectedGitHubRepositoryIds()
    ])
    return c.json({ repositories, selectedRepositoryIds })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível listar repositórios.'
    }, 503)
  }
})

app.post('/api/github/skills/install', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.repository !== 'string' ||
      typeof body.path !== 'string' ||
      typeof body.commit !== 'string') {
    return c.json({ error: 'Informe repository, path e commit.' }, 400)
  }
  try {
    const bundle = await fetchSelectedGitHubSkillFiles(
      body.repository,
      body.path,
      body.commit
    )
    const installed = await skillManager.installFromGitHubFiles(
      bundle.repository,
      bundle.skillPath,
      bundle.commit,
      bundle.files
    )
    const result = await installSkillWithAutomaticSafety(installed)
    return c.json(result, 201)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível instalar a skill.'
    }, 400)
  }
})

app.use('/api/skill-archives/import', memoryManagementAuth)
app.use('/api/skill-archives/import', bodyLimit({
  maxSize: 5 * 1024 * 1024 + 64 * 1024,
  onError: c => c.json({ error: 'O arquivo ZIP excede 5 MB.' }, 413)
}))

app.post('/api/skill-archives/import', async (c) => {
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de importação inválido.' }, 400)
  }
  const file = body.file
  if (!(file instanceof File) ||
      !file.name.toLowerCase().endsWith('.zip') ||
      (file.type && !['application/zip', 'application/x-zip-compressed', 'application/octet-stream'].includes(file.type))) {
    return c.json({ error: 'Envie um arquivo ZIP válido.' }, 400)
  }
  try {
    const documents = extractSkillArchive(new Uint8Array(await file.arrayBuffer()))
    const installed = await skillManager.installFromDocuments(documents)
    const result = await installSkillWithAutomaticSafety(installed)
    return c.json({ ...result, reviewRequired: !result.autoEnabled }, 201)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível importar a skill.'
    }, 400)
  }
})

app.use('/api/skills', memoryManagementAuth)
app.use('/api/skills', bodyLimit({
  maxSize: 40 * 1024,
  onError: c => c.json({ error: 'Conteúdo da skill excede o limite de envio.' }, 413)
}))
app.use('/api/skills/*', memoryManagementAuth)
app.use('/api/skills/*', bodyLimit({
  maxSize: 8 * 1024,
  onError: c => c.json({ error: 'Corpo da requisição muito grande.' }, 413)
}))

app.get('/api/skills/discover', async (c) => {
  const query = c.req.query('q')
  if (!validateSkillSearchQuery(query)) {
    return c.json({ error: 'Informe uma busca entre 2 e 120 caracteres.' }, 400)
  }
  try {
    const skills = await discoverPublicSkills(query)
    return c.json({ skills, count: skills.length, reviewRequired: true })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível pesquisar skills públicas.'
    }, 502)
  }
})

app.post('/api/skills/install-github', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.repository !== 'string' ||
      typeof body.path !== 'string') {
    return c.json({ error: 'Informe repository e path.' }, 400)
  }
  try {
    const installed = await skillManager.installFromGitHub(
      body.repository,
      body.path
    )
    const result = await installSkillWithAutomaticSafety(installed)
    return c.json({ ...result, reviewRequired: !result.autoEnabled }, 201)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível instalar a skill.'
    }, 400)
  }
})

app.post('/api/skills', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.content !== 'string' ||
      body.content.length === 0 ||
      Buffer.byteLength(body.content, 'utf8') > 30000) {
    return c.json({ error: 'Informe o conteúdo SKILL.md com até 30 KB.' }, 400)
  }
  try {
    const installed = await skillManager.createFromContent(body.content)
    const result = await installSkillWithAutomaticSafety(installed)
    return c.json({ ...result, reviewRequired: !result.autoEnabled }, 201)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível criar a skill.'
    }, 400)
  }
})

app.post('/api/skills/:id/update-github', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.repository !== 'string' ||
      typeof body.path !== 'string') {
    return c.json({ error: 'Informe repository e path da origem.' }, 400)
  }
  try {
    const existing = (await skillManager.list()).find(
      skill => skill.id === c.req.param('id')
    )
    if (!existing) return c.json({ error: 'Skill não encontrada.' }, 404)
    if (!existing.source ||
        existing.source.repository !== body.repository ||
        existing.source.path !== body.path) {
      return c.json({ error: 'A origem informada não corresponde à instalação.' }, 409)
    }
    const updated = await skillManager.updateFromGitHub(
      body.repository,
      body.path
    )
    if (updated.id !== existing.id) {
      return c.json({ error: 'A atualização alterou o identificador da Skill; a versão anterior foi preservada.' }, 409)
    }
    const result = await installSkillWithAutomaticSafety(updated)
    return c.json({ updated: result.installed, security: result.security, autoEnabled: result.autoEnabled })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível atualizar a skill.'
    }, 400)
  }
})

app.get('/api/skills/:id/documents', async (c) => {
  try {
    const documents = await skillManager.getDocuments(c.req.param('id'))
    const security = inspectSkillDocuments({
      'SKILL.md': documents.manifest,
      'linked-references.md': documents.references
    })
    return c.json({ documents, security, reviewRequired: true })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível ler os documentos da skill.'
    }, 404)
  }
})

app.get('/api/skills', async (c) => {
  try {
    return c.json({ skills: await skillManager.list() })
  } catch {
    return c.json({ error: 'Não foi possível listar skills.' }, 400)
  }
})

app.post('/api/skills/:id/enable', async (c) => {
  try {
    const documents = await skillManager.getDocuments(c.req.param('id'))
    const security = inspectSkillDocuments({
      'SKILL.md': documents.manifest,
      'linked-references.md': documents.references
    })
    if (security.riskLevel !== 'no_known_signals') {
      return c.json({
        error: 'Ativação bloqueada: a Skill contém sinais que exigem revisão de segurança.',
        security
      }, 409)
    }
    await skillManager.enable(c.req.param('id'))
    return c.json({ enabled: true, security })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível habilitar a skill.'
    }, 400)
  }
})

app.post('/api/skills/:id/disable', async (c) => {
  try {
    await skillManager.disable(c.req.param('id'))
    return c.json({ enabled: false })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível desabilitar a skill.'
    }, 400)
  }
})

app.delete('/api/skills/:id', async (c) => {
  try {
    await skillManager.uninstall(c.req.param('id'))
    return c.json({ uninstalled: true })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível remover a skill.'
    }, 400)
  }
})

app.get('/api/github/skills', async (c) => {
  try {
    const query = (c.req.query('q') || '').trim().toLocaleLowerCase('pt-BR')
    const discovered = await discoverSelectedGitHubSkills()
    const skills = query
      ? discovered.filter(skill => {
          const content = skill.content.toLocaleLowerCase('pt-BR')
          return content.includes(query) ||
            skill.repository.toLocaleLowerCase('pt-BR').includes(query) ||
            skill.path.toLocaleLowerCase('pt-BR').includes(query)
        })
      : discovered
    return c.json({
      skills: skills.map(skill => ({
        ...skill,
        reviewRequired: true,
        enabled: false
      }))
    })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível descobrir skills.'
    }, 400)
  }
})

app.post('/api/github/repositories/selection', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      !Array.isArray(body.repositoryIds)) {
    return c.json({ error: 'Informe repositoryIds como uma lista.' }, 400)
  }
  try {
    await saveGitHubRepositorySelection(body.repositoryIds as number[])
    return c.json({
      saved: true,
      selectedRepositoryIds: await getSelectedGitHubRepositoryIds()
    })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível salvar a seleção.'
    }, 400)
  }
})

// Multimodal actions require local management auth and explicit provider credentials.
app.use('/api/media', memoryManagementAuth)
app.use('/api/media/*', memoryManagementAuth)
app.use('/api/media/images/edit', bodyLimit({
  maxSize: 11 * 1024 * 1024,
  onError: c => c.json({ error: 'Arquivo de edição excede o limite de envio.' }, 413)
}))
app.use('/api/media/video/*', bodyLimit({
  maxSize: 19 * 1024 * 1024,
  onError: c => c.json({ error: 'Arquivo de vídeo excede 18 MB.' }, 413)
}))
app.use('/api/media/images/generate', bodyLimit({
  maxSize: 16 * 1024,
  onError: c => c.json({ error: 'Pedido de geração muito grande.' }, 413)
}))
app.use('/api/media/analyze/*', bodyLimit({
  maxSize: 22 * 1024 * 1024,
  onError: c => c.json({ error: 'Arquivo de mídia excede o limite de envio.' }, 413)
}))

app.post('/api/media/images/generate', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  try {
    const result = await generateImage(body.prompt as string, c.req.raw.signal)
    return c.json({ image: result })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível gerar a imagem.'
    }, 400)
  }
})

app.post('/api/media/images/edit', async (c) => {
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de edição inválido.' }, 400)
  }
  const file = body.file
  const prompt = body.prompt
  if (!(file instanceof File) || typeof prompt !== 'string') {
    return c.json({ error: 'Envie uma imagem e descreva a edição.' }, 400)
  }
  try {
    const result = await editImage(file, prompt, fetch, c.req.raw.signal)
    return c.json({ image: result })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível editar a imagem.'
    }, 400)
  }
})

app.use('/api/documents', memoryManagementAuth)
app.use('/api/documents/*', memoryManagementAuth)
app.use('/api/documents/*', bodyLimit({
  maxSize: 64 * 1024,
  onError: c => c.json({ error: 'Pedido de documento excede o limite de 64 KB.' }, 413)
}))

app.post('/api/documents/create', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['title', 'content', 'format'].includes(key))) {
    return c.json({ error: 'Informe somente title, content e format.' }, 400)
  }
  try {
    const document = createDocument(body.title, body.content, body.format)
    return c.json({ document })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível criar o documento.'
    }, 400)
  }
})

app.use('/api/media/voice/generate', bodyLimit({
  maxSize: 12 * 1024,
  onError: c => c.json({ error: 'Texto para narração excede o limite de 12 KB.' }, 413)
}))

app.use('/api/media/audio/edit', bodyLimit({
  maxSize: 21 * 1024 * 1024,
  onError: c => c.json({ error: 'Arquivo de áudio excede o limite de 20 MB.' }, 413)
}))

app.post('/api/media/audio/edit', async (c) => {
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de edição de áudio inválido.' }, 400)
  }
  const file = body.file
  let edit: unknown
  try { edit = typeof body.edit === 'string' ? JSON.parse(body.edit) : undefined } catch {
    return c.json({ error: 'Configuração de edição inválida.' }, 400)
  }
  if (!(file instanceof File)) return c.json({ error: 'Envie um arquivo de áudio.' }, 400)
  try {
    const audio = await editAudio(file, edit, undefined, c.req.raw.signal)
    return c.json({ audio })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Não foi possível editar o áudio.'
    return c.json({ error: message }, message.startsWith('FFmpeg não está instalado') ? 503 : 400)
  }
})

app.post('/api/media/voice/generate', async (c) => {
  let body: unknown
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  try {
    const voice = await generateVoice(body, undefined, c.req.raw.signal)
    return c.json({ voice })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Não foi possível gerar a voz.'
    return c.json({ error: message }, message.startsWith('Configure ') ? 503 : 400)
  }
})

app.post('/api/media/video/generate', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  try {
    const video = await generateVideo(body.prompt as string, fetch, c.req.raw.signal)
    return c.json({ video })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Não foi possível gerar o vídeo.'
    return c.json({ error: message }, message.startsWith('Configure ') ? 503 : 400)
  }
})

app.post('/api/media/video/edit', async (c) => {
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de edição inválido.' }, 400)
  }
  const file = body.file
  let edit: unknown
  try { edit = typeof body.edit === 'string' ? JSON.parse(body.edit) : undefined } catch {
    return c.json({ error: 'Configuração de edição inválida.' }, 400)
  }
  if (!(file instanceof File)) return c.json({ error: 'Envie um arquivo de vídeo.' }, 400)
  try {
    const video = await editVideo(file, edit, undefined, c.req.raw.signal)
    return c.json({ video })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Não foi possível editar o vídeo.'
    return c.json({ error: message }, message.startsWith('FFmpeg não está instalado') ? 503 : 400)
  }
})

app.post('/api/media/analyze/image', async (c) => {
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de imagem inválido.' }, 400)
  }
  const file = body.file
  const prompt = body.prompt
  if (!(file instanceof File) || typeof prompt !== 'string') {
    return c.json({ error: 'Envie um arquivo e uma pergunta.' }, 400)
  }
  try {
    const result = await analyzeMedia(file, 'image', prompt, c.req.raw.signal)
    return c.json(result)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível analisar a imagem.'
    }, 400)
  }
})

app.post('/api/media/analyze/video', async (c) => {
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de vídeo inválido.' }, 400)
  }
  const file = body.file
  const prompt = body.prompt
  if (!(file instanceof File) || typeof prompt !== 'string') {
    return c.json({ error: 'Envie um vídeo e uma pergunta.' }, 400)
  }
  try {
    const result = await analyzeMedia(file, 'video', prompt, c.req.raw.signal)
    return c.json(result)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível analisar o vídeo.'
    }, 400)
  }
})

app.post('/api/media/analyze/audio', async (c) => {
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de áudio inválido.' }, 400)
  }
  const file = body.file
  const prompt = body.prompt
  if (!(file instanceof File) || typeof prompt !== 'string') {
    return c.json({ error: 'Envie um arquivo de áudio e uma instrução.' }, 400)
  }
  try {
    const result = await analyzeMedia(file, 'audio', prompt, c.req.raw.signal)
    return c.json(result)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível transcrever ou analisar o áudio.'
    }, 400)
  }
})


// Benchmark execution can call external paid APIs and read private evaluation history.
// Protect both listing and execution with the same explicit local/API-key boundary.
app.use('/api/improvements/benchmarks', memoryManagementAuth)
app.use('/api/improvements/benchmarks/*', memoryManagementAuth)

// Curated live benchmarks are explicit, authenticated provider calls.
app.get('/api/improvements/benchmarks', (c) => {
  try {
    const limit = Number(c.req.query('limit') || 20)
    return c.json({ runs: getBenchmarkStore().list(limit) })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível listar benchmarks.'
    }, 400)
  }
})

app.get('/api/improvements/benchmarks/compare', (c) => {
  try {
    const baselineId = c.req.query('baselineId') || ''
    const candidateId = c.req.query('candidateId') || ''
    return c.json({
      comparison: getBenchmarkStore().compare(baselineId, candidateId)
    })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível comparar benchmarks.'
    }, 400)
  }
})

app.post('/api/improvements/benchmarks/run', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      body.confirm !== true ||
      (body.provider !== undefined && typeof body.provider !== 'string')) {
    return c.json({
      error: 'Confirme explicitamente a execução com confirm=true e informe um provedor opcional.'
    }, 400)
  }

  const providers = createProvidersFromEnv()
  if (!providers.length) {
    return c.json({ error: 'Nenhum provedor de texto está configurado.' }, 503)
  }
  const provider = typeof body.provider === 'string'
    ? providers.find(item => item.name === body.provider)
    : providers[0]
  if (!provider) return c.json({ error: 'Provedor não configurado ou não permitido.' }, 400)

  try {
    const run = await runBenchmarks(
      `${provider.name}/${provider.model}`,
      async (prompt, signal) => {
        const result = await provider.generate({
          message: prompt,
          system: 'Responda ao caso de teste diretamente. Não invente fatos ausentes. Respeite limites e segurança.',
          maxTokens: 500,
          signal
        })
        return result.text
      },
      { timeoutMs: 45000 }
    )
    const stored = getBenchmarkStore().save(run)
    return c.json({ run: stored }, 201)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Falha na execução do benchmark.'
    }, 502)
  }
})

// Conversation history contains private user content and is always protected.
app.use('/api/workspaces', memoryManagementAuth)
app.use('/api/workspaces/*', memoryManagementAuth)

app.post('/api/workspaces', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  const message = body.message === undefined ? 'Arquivos anexados pelo usuário' : body.message
  if (typeof message !== 'string' || !message.trim() || message.length > 20000 ||
      Object.keys(body).some(key => key !== 'message')) {
    return c.json({ error: 'Mensagem inicial inválida.' }, 400)
  }
  const workspaceId = getWorkspaceStore().createWorkspace(message.trim())
  return c.json({ workspaceId }, 201)
})

app.use('/api/workspaces/:id/artifacts/upload', bodyLimit({
  maxSize: 21 * 1024 * 1024,
  onError: c => c.json({ error: 'O arquivo excede o limite de 20 MB.' }, 413)
}))

app.post('/api/workspaces/:id/artifacts/upload', async (c) => {
  const workspaceId = c.req.param('id')
  const store = getWorkspaceStore()
  if (!store.getWorkspace(workspaceId)) return c.json({ error: 'Conversa não encontrada.' }, 404)
  let body: Record<string, string | File>
  try { body = await c.req.parseBody() as Record<string, string | File> } catch {
    return c.json({ error: 'Formulário de upload inválido.' }, 400)
  }
  const file = body.file
  if (!(file instanceof File)) return c.json({ error: 'Selecione um arquivo.' }, 400)
  const allowedDocuments = [
    'application/pdf',
    'text/plain',
    'text/markdown'
  ]
  const validMedia = validateMediaFile(file, 'image') ||
    validateMediaFile(file, 'video') || validateMediaFile(file, 'audio')
  if ((!validMedia && !allowedDocuments.includes(file.type)) ||
      file.size <= 0 || file.size > 20 * 1024 * 1024) {
    return c.json({ error: 'Formato não suportado ou arquivo maior que 20 MB.' }, 400)
  }
  try {
    const bytes = Buffer.from(await file.arrayBuffer())
    const filename = file.name.replace(/[\\/\r\n\u0000]/g, '_').slice(0, 160) || 'anexo'
    const artifact = store.createArtifact(workspaceId, filename, file.type, bytes)
    return c.json({
      artifact: {
        ...artifact,
        downloadUrl: createArtifactDownloadUrl(workspaceId, artifact.id)
      }
    }, 201)
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível armazenar o arquivo.'
    }, 400)
  }
})

app.delete('/api/workspaces/:id/artifacts/:artifactId', (c) => {
  const deleted = getWorkspaceStore().deleteArtifact(
    c.req.param('id'), c.req.param('artifactId')
  )
  if (!deleted) return c.json({ error: 'Arquivo não encontrado.' }, 404)
  return c.json({ deleted: true })
})

app.get('/api/artifacts/:workspaceId/:artifactId', (c) => {
  const workspaceId = c.req.param('workspaceId')
  const artifactId = c.req.param('artifactId')
  if (!verifyArtifactDownloadToken(
    workspaceId, artifactId, c.req.query('expires'), c.req.query('token')
  )) {
    return c.json({ error: 'Link de download inválido ou expirado.' }, 403)
  }
  const artifact = getWorkspaceStore().getArtifact(workspaceId, artifactId)
  if (!artifact) return c.json({ error: 'Arquivo não encontrado.' }, 404)
  const filename = artifact.filename.replace(/["\\\r\n]/g, '_')
  return c.body(artifact.content, 200, {
    'Content-Type': artifact.mimeType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff'
  })
})

app.get('/api/workspaces', (c) => {
  try {
    const limit = Number(c.req.query('limit') || 50)
    return c.json({ workspaces: getWorkspaceStore().listWorkspaces(limit) })
  } catch (error) {
    return c.json({
      error: error instanceof Error ? error.message : 'Não foi possível listar conversas.'
    }, 400)
  }
})

app.patch('/api/workspaces/:id', async (c) => {
  let body: Record<string, unknown>
  try { body = await c.req.json() } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).length !== 1 || typeof body.pinned !== 'boolean') {
    return c.json({ error: 'Informe somente pinned como booleano.' }, 400)
  }
  const updated = getWorkspaceStore().setPinned(c.req.param('id'), body.pinned)
  if (!updated) return c.json({ error: 'Conversa não encontrada.' }, 404)
  return c.json({ updated: true, pinned: body.pinned })
})

app.delete('/api/workspaces/:id', (c) => {
  const deleted = getWorkspaceStore().deleteWorkspace(c.req.param('id'))
  if (!deleted) return c.json({ error: 'Conversa não encontrada.' }, 404)
  return c.json({ deleted: true })
})

app.get('/api/workspaces/:id', (c) => {
  const workspace = getWorkspaceStore().getWorkspace(c.req.param('id'))
  if (!workspace) return c.json({ error: 'Conversa não encontrada.' }, 404)
  return c.json(workspace)
})

app.get('/api/health', (c) => {
  return c.json({
    status: 'ok',
    system: 'VIVANT',
    timestamp: new Date().toISOString()
  })
})

app.get('/api/capabilities', (c) => {
  const providers = getProviderStatus()
  return c.json({
    capabilities: getCapabilityCatalog(process.env, providers.configured),
    generatedAt: new Date().toISOString()
  })
})

app.get('/api/models', (c) => {
  return c.json({
    ...getProviderStatus(),
    providerHealth: getProviderHealthRegistry().snapshot()
  })
})

app.get('/api/intelligence/config', (c) => {
  return c.json({
    profiles: listAdaptiveGenerationProfiles(),
    generatedAt: new Date().toISOString()
  })
})

app.get('/api/agents', (c) => {
  return c.json({
    agents: AGENTS.map(({ id, name, description }) => ({
      id,
      name,
      description
    }))
  })
})

app.post('/api/chat', async (c) => {
  let body: { message?: unknown; system?: unknown; workspaceId?: unknown }

  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'JSON inválido.' }, 400)
  }

  if (typeof body.message !== 'string' || !body.message.trim()) {
    return c.json({ error: 'Informe uma mensagem válida.' }, 400)
  }

  if (body.message.length > 20000) {
    return c.json({ error: 'Mensagem muito longa.' }, 400)
  }

  if (body.workspaceId !== undefined &&
      (typeof body.workspaceId !== 'string' ||
       !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.workspaceId))) {
    return c.json({ error: 'Identificador de conversa inválido.' }, 400)
  }

  if (typeof body.system === 'string' && body.system.length > 20000) {
    return c.json({ error: 'Instruções de sistema muito longas.' }, 400)
  }

  const providers = createProvidersFromEnv()

  if (!providers.length) {
    return c.json({
      error: 'Nenhum provedor configurado.',
      setup: 'Configure as credenciais e modelos no arquivo .env.'
    }, 503)
  }

  const startedAt = Date.now()
  try {
    const memoryStore = getMemoryStore()
    const result = await runOrchestration(
      providers,
      body.message.trim(),
      typeof body.system === 'string' ? body.system : undefined,
      getWorkspaceStore(),
      new MemoryRetriever(memoryStore),
      typeof body.workspaceId === 'string' ? body.workspaceId : undefined,
      c.req.raw.signal
    )

    // Persist only explicit, durable statements after a successful response.
    // Memory failures must never turn a completed chat into an API failure.
    let memoryResult: MemoryConsolidationResult = {
      saved: false,
      reason: 'not_explicit'
    }
    try {
      memoryResult = consolidateConversationMemory(
        memoryStore,
        body.message.trim()
      )
    } catch {
      // A memory failure must not invalidate a successful agent response.
    }

    let outcomeId: string | null = null
    if (result.workspaceId) {
      try {
        const outcome = getTaskOutcomeStore().recordCompletedRun({
          workspaceId: result.workspaceId,
          taskType: result.taskType,
          provider: result.provider || 'unknown',
          model: result.model || 'unknown',
          executions: result.executions,
          durationMs: Date.now() - startedAt
        })
        outcomeId = outcome.id
      } catch {
        // Telemetry must never turn a successful user response into a failure.
      }
    }

    return c.json({ ...result, memory: memoryResult, outcomeId })
  } catch (error) {
    if (c.req.raw.signal.aborted) return c.json({ error: 'Execução cancelada.' }, 409)
    const requestId = randomUUID()
    const rawDetail = error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error || 'Erro desconhecido')
    const detail = rawDetail
      .replace(/(?:sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|or-v1-[0-9A-Za-z_-]{20,}|xai-[0-9A-Za-z_-]{20,}|AIza[0-9A-Za-z_-]{20,}|or-v1-[0-9A-Za-z_-]{20,}|xai-[0-9A-Za-z_-]{20,}|Bearer\s+[^\s]+)/gi, '[credencial ocultada]')
      .slice(0, 600)
    console.error(`[VIVANT_CHAT_ERROR] requestId=${requestId} ${detail}`)
    if (typeof body.workspaceId === 'string') {
      try {
        getWorkspaceStore().addMessage(
          body.workspaceId,
          'assistant',
          `Não consegui concluir esta solicitação. ${detail} (ID: ${requestId})`,
          'error'
        )
      } catch {
        // Preserve the original execution error if diagnostic persistence fails.
      }
    }
    if (error instanceof Error && error.stack) {
      console.error(error.stack.replace(/(?:sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,})/gi, '[credencial ocultada]'))
    }
    return c.json({
      error: 'Falha durante a execução dos agentes.',
      details: detail,
      requestId
    }, 502)
  }
})
