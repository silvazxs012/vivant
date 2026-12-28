import { discoverPublicSkills, validateSkillSearchQuery } from './discovery.js'
import { discoverSelectedGitHubSkills, fetchSelectedGitHubSkillFiles } from '../github/app.js'
import { skillManager } from './manager.js'
import { inspectSkillDocuments } from './security.js'
import type { ToolRegistry } from '../tools/registry.js'

interface Candidate {
  source: 'github-public' | 'github-private'
  repository: string
  path: string
  name: string
  description: string
  stars: number
  commit?: string
  manifest?: string
  riskWarnings: string[]
  score: number
  reasons: string[]
}

export interface OrthogonalCapability {
  name: string
  slug: string
  description: string
  endpoints: Array<{ path: string; method: string; description: string; verified: boolean; score: number }>
  installable: false
}

const STOP_WORDS = new Set([
  'quero','preciso','fazer','faca','para','com','uma','uns','umas',
  'the','and','for','with','from','that','this','skill','skills','agent',
  'que','ela','ele','pra','sem','sobre','dos','das','nos','nas','por','mais',
  'muito','pouco','algo','alguma','algum','vivant'
])

function tokens(value: string): string[] {
  return [...new Set(value.toLocaleLowerCase('pt-BR')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/).filter(token => token.length > 2 && !STOP_WORDS.has(token)))]
}

function parseManifest(content: string): { name: string; description: string } | null {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match || Buffer.byteLength(content, 'utf8') > 30000) return null
  const fields: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const item = line.match(/^([a-zA-Z][a-zA-Z0-9_-]*):\s*(.*)$/)
    if (item) fields[item[1]] = item[2].trim().replace(/^['"]|['"]$/g, '')
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.name || '') ||
      !fields.description || fields.description.length > 1024) return null
  return { name: fields.name, description: fields.description }
}

export function scoreSkillCandidate(query: string, candidate: Pick<Candidate, 'name' | 'description' | 'stars' | 'riskWarnings'>): { score: number; reasons: string[] } {
  const wanted = tokens(query)
  const nameTokens = tokens(candidate.name.replace(/-/g, ' '))
  const descriptionTokens = tokens(candidate.description)
  if (!wanted.length) return { score: 0, reasons: ['Busca sem termos específicos.'] }

  const matches = (token: string, values: string[]) => values.some(value =>
    value === token || (token.length >= 4 && value.length >= 4 &&
      (value.startsWith(token) || token.startsWith(value)))
  )
  const nameMatches = wanted.filter(token => matches(token, nameTokens)).length
  const descriptionMatches = wanted.filter(token => matches(token, descriptionTokens)).length
  const coverage = (nameMatches * 1.5 + descriptionMatches) / (wanted.length * 2.5)
  const exactPhrase = candidate.description.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')) ||
    candidate.name.replace(/-/g, ' ').toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR'))
  const popularity = Math.min(1, Math.log10(Math.max(0, candidate.stars) + 1) / 4) * 0.08
  const riskPenalty = candidate.riskWarnings.length ? Math.min(0.6, candidate.riskWarnings.length * 0.2) : 0
  const score = Math.max(0, Math.min(1, coverage * 0.82 + (exactPhrase ? 0.1 : 0) + popularity - riskPenalty))
  const reasons = [
    `Correspondência dos termos: ${Math.round(coverage * 100)}%.`,
    candidate.stars ? `Popularidade observada: ${candidate.stars} estrelas.` : 'Popularidade não informada.',
    candidate.riskWarnings.length ? `Alertas preliminares: ${candidate.riskWarnings.length}.` : 'Nenhum alerta preliminar conhecido.'
  ]
  return { score, reasons }
}

export async function discoverOrthogonalCapabilities(
  query: string,
  apiKey = process.env.ORTHOGONAL_API_KEY?.trim() || '',
  fetchImpl: typeof fetch = fetch
): Promise<OrthogonalCapability[]> {
  if (!apiKey) return []
  const response = await fetchImpl('https://www.orthogonal.com/v1/search', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ prompt: query, limit: 5 }),
    signal: AbortSignal.timeout(12000)
  })
  if (!response.ok) throw new Error(`Orthogonal respondeu HTTP ${response.status} na busca de APIs.`)
  const payload = await response.json() as {
    success?: boolean
    results?: Array<{
      name?: string; slug?: string; description?: string
      endpoints?: Array<{ path?: string; method?: string; description?: string; verified?: boolean; score?: number }>
    }>
  }
  if (payload.success !== true || !Array.isArray(payload.results)) {
    throw new Error('Resposta de pesquisa da Orthogonal inválida.')
  }
  return payload.results.slice(0, 2).flatMap(api => {
    if (typeof api.name !== 'string' || typeof api.slug !== 'string') return []
    const endpoints = (api.endpoints || []).filter(endpoint =>
      typeof endpoint.path === 'string' && endpoint.path.startsWith('/') &&
      typeof endpoint.description === 'string'
    ).slice(0, 2).map(endpoint => ({
      path: endpoint.path!, method: endpoint.method || 'GET',
      description: endpoint.description!.slice(0, 220), verified: endpoint.verified === true,
      score: Math.max(0, Math.min(1, Number(endpoint.score) || 0))
    }))
    return endpoints.length ? [{
      name: api.name, slug: api.slug,
      description: (api.description || '').slice(0, 220),
      endpoints, installable: false as const
    }] : []
  })
}

async function collectCandidates(query: string): Promise<{ candidates: Candidate[]; sources: Record<string, string>; orthogonalCapabilities: OrthogonalCapability[] }> {
  const [publicResult, privateResult, orthogonalResult] = await Promise.allSettled([
    discoverPublicSkills(query),
    discoverSelectedGitHubSkills(),
    discoverOrthogonalCapabilities(query)
  ])
  const candidates: Candidate[] = []
  const sources: Record<string, string> = {}
  let orthogonalCapabilities: OrthogonalCapability[] = []

  if (publicResult.status === 'fulfilled') {
    sources.githubPublic = 'ok'
    for (const item of publicResult.value) {
      const scored = scoreSkillCandidate(query, item)
      candidates.push({
        source: 'github-public', repository: item.repository, path: item.path,
        name: item.name, description: item.description, stars: item.stars,
        riskWarnings: item.riskWarnings, score: scored.score, reasons: scored.reasons
      })
    }
  } else sources.githubPublic = publicResult.reason instanceof Error ? publicResult.reason.message : 'Falha na pesquisa pública.'

  if (privateResult.status === 'fulfilled') {
    sources.githubPrivate = 'ok'
    for (const item of privateResult.value) {
      const metadata = parseManifest(item.content)
      if (!metadata) continue
      const riskWarnings = inspectSkillDocuments({ 'SKILL.md': item.content }).findings.map(f => f.message)
      const scored = scoreSkillCandidate(query, { ...metadata, stars: 0, riskWarnings })
      candidates.push({
        source: 'github-private', repository: item.repository, path: item.path,
        name: metadata.name, description: metadata.description, stars: 0,
        commit: item.commit, manifest: item.content, riskWarnings,
        score: scored.score, reasons: scored.reasons
      })
    }
  } else sources.githubPrivate = privateResult.reason instanceof Error ? privateResult.reason.message : 'Falha na pesquisa privada.'

  if (orthogonalResult.status === 'fulfilled') {
    sources.orthogonal = process.env.ORTHOGONAL_API_KEY?.trim() ? 'ok' : 'not_configured'
    orthogonalCapabilities = orthogonalResult.value
  } else sources.orthogonal = orthogonalResult.reason instanceof Error ? orthogonalResult.reason.message : 'Falha na pesquisa Orthogonal.'

  const deduped = new Map<string, Candidate>()
  for (const candidate of candidates) {
    const key = candidate.name.toLowerCase()
    const previous = deduped.get(key)
    if (!previous || candidate.score > previous.score) deduped.set(key, candidate)
  }
  return {
    candidates: [...deduped.values()].sort((a, b) => b.score - a.score || b.stars - a.stars),
    sources, orthogonalCapabilities
  }
}

async function findAndInstallBest(query: string) {
  if (!validateSkillSearchQuery(query)) throw new Error('Informe uma busca entre 2 e 120 caracteres.')
  const { candidates, sources, orthogonalCapabilities } = await collectCandidates(query)
  const ranked = candidates.slice(0, 4).map(({ manifest, ...item }) => ({ ...item, description: item.description.slice(0, 200), riskWarnings: item.riskWarnings.slice(0, 2).map(warning => warning.slice(0, 180)), reasons: item.reasons.slice(0, 3) }))
  const safeCandidates = candidates.filter(candidate => candidate.riskWarnings.length === 0)
  const best = safeCandidates[0]
  if (!best || best.score < 0.48) {
    return {
      installed: false, reason: best ? 'A melhor correspondência não atingiu o limite mínimo de qualidade.' : 'Nenhuma Skill sem alertas preliminares de segurança foi encontrada.',
      threshold: 0.48, candidates: ranked, sources, orthogonalCapabilities
    }
  }

  const existing = (await skillManager.list()).find(item => item.id === best.name)
  if (existing) {
    const documents = await skillManager.getDocuments(existing.id)
    const security = inspectSkillDocuments({ 'SKILL.md': documents.manifest, 'linked-references.md': documents.references })
    return {
      installed: false, alreadyInstalled: true, skill: existing, security,
      instructions: existing.enabled && security.riskLevel === 'no_known_signals' ? documents.manifest.slice(0, 3500) : '',
      candidates: ranked, sources, orthogonalCapabilities
    }
  }

  let installed
  if (best.source === 'github-private') {
    const bundle = await fetchSelectedGitHubSkillFiles(best.repository, best.path, best.commit!)
    installed = await skillManager.installFromGitHubFiles(
      bundle.repository, bundle.skillPath, bundle.commit, bundle.files
    )
  } else {
    const repositoryUrl = `https://github.com/${best.repository}`
    installed = await skillManager.installFromGitHub(repositoryUrl, best.path)
  }

  const documents = await skillManager.getDocuments(installed.id)
  const security = inspectSkillDocuments({
    'SKILL.md': documents.manifest,
    'linked-references.md': documents.references
  })
  const autoEnabled = security.riskLevel === 'no_known_signals' && installed.compatible !== false
  if (autoEnabled) await skillManager.enable(installed.id)
  else await skillManager.disable(installed.id)

  return {
    installed: true, autoEnabled,
    skill: { ...installed, enabled: autoEnabled },
    score: best.score, reasons: best.reasons, security,
    instructions: documents.manifest.slice(0, 6000),
    candidates: ranked, sources, orthogonalCapabilities
  }
}

/** Adds an agent-callable Find Skill action; only the highest-ranked strong match is installed. */
export function registerAutonomousSkillTool(registry: ToolRegistry): void {
  registry.register({
    name: 'skills.find.install',
    description: 'Encontre e instale automaticamente a melhor Skill para uma necessidade específica. Pesquisa GitHub público e repositórios privados autorizados em paralelo, classifica por correspondência real e reputação, instala somente a melhor correspondência acima do limite e ativa apenas se a auditoria não encontrar sinais de risco. Use quando faltar uma habilidade especializada. Input: { "query": "descrição específica da capacidade necessária" }.',
    agents: ['reasoning', 'research', 'programming', 'communication', 'audit', 'synthesis', 'media'],
    timeoutMs: 180000,
    validate: (input): input is Record<string, unknown> =>
      Boolean(input) && typeof input === 'object' && !Array.isArray(input) &&
      Object.keys(input as object).length === 1 &&
      typeof (input as Record<string, unknown>).query === 'string' &&
      validateSkillSearchQuery((input as Record<string, unknown>).query),
    execute: async ({ query }) => findAndInstallBest(query as string)
  })
}
