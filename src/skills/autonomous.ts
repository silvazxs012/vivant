import { discoverPublicSkills, validateSkillSearchQuery } from './discovery.js'
import { discoverSelectedGitHubSkills, fetchSelectedGitHubSkillFiles } from '../github/app.js'
import { skillManager } from './manager.js'
import { inspectSkillDocuments } from './security.js'
import type { ToolRegistry } from '../tools/registry.js'

interface Candidate {
  source: 'github-public' | 'github-private' | 'orthogonal'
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

const WEATHER_QUERY_TERMS = new Set([
  'previsao', 'tempo', 'clima', 'meteorologia', 'temperatura', 'chuva', 'chuvas', 'vento', 'ventos'
])

/** Maps common Portuguese weather requests to the English terms used by many Skill catalogs. */
function expandSkillSearchQuery(query: string): string {
  const normalized = tokens(query)
  if (normalized.some(token => WEATHER_QUERY_TERMS.has(token))) return 'weather forecast'
  return query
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

const ORTHOGONAL_SKILLS_README = 'https://raw.githubusercontent.com/orthogonal-sh/skills/main/README.md'
const ORTHOGONAL_SKILLS_REPOSITORY = 'orthogonal-sh/skills'

export async function discoverOrthogonalSkills(
  query: string,
  fetchImpl: typeof fetch = fetch
): Promise<Candidate[]> {
  if (!validateSkillSearchQuery(query)) {
    throw new Error('Informe uma busca entre 2 e 120 caracteres.')
  }
  const searchQuery = expandSkillSearchQuery(query)
  const response = await fetchImpl(ORTHOGONAL_SKILLS_README, {
    headers: { Accept: 'text/plain', 'User-Agent': 'VIVANT-Orthogonal-Skill-Discovery' },
    signal: AbortSignal.timeout(12000)
  })
  if (!response.ok) throw new Error(`Catálogo de Skills Orthogonal respondeu HTTP ${response.status}.`)
  const readme = await response.text()
  if (Buffer.byteLength(readme, 'utf8') > 200000) {
    throw new Error('Catálogo de Skills Orthogonal excede 200 KB.')
  }

  const entries = [...readme.matchAll(/^\|\s*\[([^\]]+)\]\(skills\/([a-z0-9-]+)\)\s*\|\s*([^|]+)\|\s*$/gm)]
    .map(match => ({
      label: match[1].trim(),
      folder: match[2],
      description: match[3].trim()
    }))
    .filter(item => item.folder !== 'orthogonal-find-skill' && item.folder !== 'orthogonal-skill-creator')
  const ranked = entries.map(item => ({
    ...item,
    preliminary: scoreSkillCandidate(searchQuery, {
      name: item.label,
      description: item.description,
      stars: 0,
      riskWarnings: []
    }).score
  })).filter(item => item.preliminary >= 0.20)
    .sort((a, b) => b.preliminary - a.preliminary)
    .slice(0, 8)

  const candidates = await Promise.all(ranked.map(async item => {
    const manifestUrl = `https://raw.githubusercontent.com/${ORTHOGONAL_SKILLS_REPOSITORY}/main/skills/${item.folder}/SKILL.md`
    const manifestResponse = await fetchImpl(manifestUrl, {
      headers: { Accept: 'text/plain', 'User-Agent': 'VIVANT-Orthogonal-Skill-Discovery' },
      signal: AbortSignal.timeout(12000)
    })
    if (!manifestResponse.ok) return null
    const manifest = await manifestResponse.text()
    const metadata = parseManifest(manifest)
    if (!metadata) return null
    const riskWarnings = inspectSkillDocuments({ 'SKILL.md': manifest }).findings.map(finding => finding.message)
    const scored = scoreSkillCandidate(searchQuery, {
      name: metadata.name,
      description: metadata.description,
      stars: 0,
      riskWarnings
    })
    return {
      source: 'orthogonal' as const,
      repository: ORTHOGONAL_SKILLS_REPOSITORY,
      path: `skills/${item.folder}`,
      name: metadata.name,
      description: metadata.description,
      stars: 0,
      manifest,
      riskWarnings,
      score: scored.score,
      reasons: [...scored.reasons, 'Origem: catálogo oficial Orthogonal.']
    }
  }))
  return candidates.filter((item): item is Exclude<typeof item, null> => item !== null)
}

async function collectCandidates(query: string): Promise<{ candidates: Candidate[]; sources: Record<string, string> }> {
  const [publicResult, privateResult, orthogonalResult] = await Promise.allSettled([
    discoverPublicSkills(query),
    discoverSelectedGitHubSkills(),
    discoverOrthogonalSkills(query)
  ])
  const candidates: Candidate[] = []
  const sources: Record<string, string> = {}
  let orthogonalSkills: Candidate[] = []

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
    sources.orthogonalSkills = 'ok'
    orthogonalSkills = orthogonalResult.value
    candidates.push(...orthogonalSkills)
  } else sources.orthogonalSkills = orthogonalResult.reason instanceof Error ? orthogonalResult.reason.message : 'Falha na pesquisa de Skills Orthogonal.'

  const deduped = new Map<string, Candidate>()
  for (const candidate of candidates) {
    const key = candidate.name.toLowerCase()
    const previous = deduped.get(key)
    if (!previous || candidate.score > previous.score) deduped.set(key, candidate)
  }
  return {
    candidates: [...deduped.values()].sort((a, b) => b.score - a.score || b.stars - a.stars),
    sources
  }
}

export interface SkillCandidateForRanking {
  name: string
  description: string
  repository: string
  path: string
  score: number
}

export interface SemanticSkillRanking {
  candidateIndex: number
  confidence: number
  reason: string
}

export type SemanticSkillRanker = (
  taskContext: string,
  candidates: SkillCandidateForRanking[]
) => Promise<SemanticSkillRanking | null>

/** Accepts only a valid candidate index and sufficiently confident semantic ranking. */
export function parseSemanticSkillRanking(raw: string, candidateCount: number): SemanticSkillRanking | null {
  const cleaned = raw.trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/i, '')
  let value: unknown
  try { value = JSON.parse(cleaned) } catch { return null }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const item = value as Record<string, unknown>
  if (!Number.isInteger(item.candidateIndex) ||
      (item.candidateIndex as number) < 0 ||
      (item.candidateIndex as number) >= candidateCount ||
      typeof item.confidence !== 'number' ||
      !Number.isFinite(item.confidence) ||
      item.confidence < 0.72 || item.confidence > 1 ||
      typeof item.reason !== 'string' || !item.reason.trim()) return null
  return {
    candidateIndex: item.candidateIndex as number,
    confidence: item.confidence,
    reason: item.reason.slice(0, 500)
  }
}

async function findAndInstallBest(
  query: string,
  taskContext?: string,
  semanticRanker?: SemanticSkillRanker
) {
  if (!validateSkillSearchQuery(query)) throw new Error('Informe uma busca entre 2 e 120 caracteres.')
  const { candidates, sources } = await collectCandidates(query)
  const ranked = candidates.slice(0, 4).map(({ manifest, ...item }) => ({ ...item, description: item.description.slice(0, 200), riskWarnings: item.riskWarnings.slice(0, 2).map(warning => warning.slice(0, 180)), reasons: item.reasons.slice(0, 3) }))
  const safeCandidates = candidates.filter(candidate => candidate.riskWarnings.length === 0)
  let best = safeCandidates[0]
  let semanticReason = ''
  let relevanceThreshold = 0.48

  if (taskContext && semanticRanker) {
    // Lexical search is only a retrieval hint: Portuguese phrasing, synonyms and
    // task descriptions often score low despite a genuinely relevant Skill.
    // Let the semantic ranker compare the best safe candidates before rejecting.
    const shortlist = safeCandidates.slice(0, 8)
    if (shortlist.length) {
      const selection = await semanticRanker(taskContext.slice(0, 12000), shortlist.map(candidate => ({
        name: candidate.name,
        description: candidate.description,
        repository: candidate.repository,
        path: candidate.path,
        score: candidate.score
      })))
      if (selection && selection.confidence >= 0.72) {
        best = shortlist[selection.candidateIndex]
        semanticReason = selection.reason
        relevanceThreshold = 0.20
      } else {
        best = safeCandidates[0]
      }
    }
  }

  if (!best || best.score < relevanceThreshold) {
    return {
      installed: false, reason: best ? 'A melhor correspondência não atingiu o limite mínimo de qualidade.' : 'Nenhuma Skill sem alertas preliminares de segurança foi encontrada.',
      threshold: relevanceThreshold, candidates: ranked, sources
    }
  }

  const existing = (await skillManager.list()).find(item => item.id === best.name)
  if (existing) {
    const documents = await skillManager.getDocuments(existing.id)
    const security = inspectSkillDocuments({ 'SKILL.md': documents.manifest, 'linked-references.md': documents.references })
    return {
      installed: false, alreadyInstalled: true, skill: existing, security,
      instructions: existing.enabled && security.riskLevel === 'no_known_signals' ? documents.manifest.slice(0, 3500) : '',
      candidates: ranked, sources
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
    score: best.score, reasons: [...best.reasons, ...(semanticReason ? ['Seleção semântica: ' + semanticReason] : [])], security,
    instructions: documents.manifest.slice(0, 6000),
    candidates: ranked, sources
  }
}

/** Adds an agent-callable Find Skill action; only the highest-ranked strong match is installed. */
export function registerAutonomousSkillTool(registry: ToolRegistry, semanticRanker?: SemanticSkillRanker): void {
  registry.register({
    name: 'skills.find.install',
    description: 'Encontre e instale automaticamente a melhor Skill para uma necessidade específica. Pesquisa GitHub público e repositórios privados autorizados em paralelo, classifica por correspondência real e reputação, instala somente a melhor correspondência acima do limite e ativa apenas se a auditoria não encontrar sinais de risco. Use quando faltar uma habilidade especializada. Input: { "query": "descrição da capacidade necessária", "context": "pedido original para comparação semântica" }.',
    agents: ['reasoning', 'research', 'programming', 'communication', 'audit', 'synthesis', 'media'],
    timeoutMs: 180000,
    validate: (input): input is Record<string, unknown> =>
      Boolean(input) && typeof input === 'object' && !Array.isArray(input) &&
      Object.keys(input as object).every(key => key === 'query' || key === 'context') &&
      (Object.keys(input as object).length === 1 || Object.keys(input as object).length === 2) &&
      typeof (input as Record<string, unknown>).query === 'string' &&
      validateSkillSearchQuery((input as Record<string, unknown>).query) &&
      ((input as Record<string, unknown>).context === undefined ||
        (typeof (input as Record<string, unknown>).context === 'string' &&
         ((input as Record<string, unknown>).context as string).length <= 12000)),
    execute: async ({ query, context }) => findAndInstallBest(
      query as string,
      typeof context === 'string' ? context : undefined,
      semanticRanker
    )
  })
}


export interface ContextualSkillDecision {
  needSkill: boolean
  searchQuery: string
  reason: string
  expectedBenefit: number
  confidence: number
}

/**
 * Cheap local gate: avoid spending a model call or searching Skills for greetings,
 * arithmetic and ordinary questions. Specialized creation/workflow requests are
 * evaluated semantically by the model before any installation is attempted.
 */
export function shouldEvaluateSkillNeed(message: string, hasAttachments = false): boolean {
  const text = message.trim().toLocaleLowerCase('pt-BR')
  if (!text) return false
  if (/^(oi|olá|ola|bom dia|boa tarde|boa noite|obrigado|obrigada|valeu|tudo bem)[!.?\s]*$/i.test(text)) return false
  if (/^(?:quanto(?:\s+é|\s+e)?\s+)?\d+(?:[.,]\d+)?\s*[x×*+\-/÷]\s*\d+(?:[.,]\d+)?\s*[?!.]*$/i.test(text)) return false
  if (/^(?:oi|olá|ola|bom dia|boa tarde|boa noite)[,\s]+/.test(text) && text.split(/\s+/).length < 8) return false
  if (hasAttachments) return true

  const specializedIntent = /\b(produto(?:s)?\s+(?:digital|low.?ticket)|low.?ticket|ticket\s+baixo|oferta(?:s)?|copywriting|copy\s+de\s+vendas|landing\s+page|página\s+de\s+vendas|funil\s+de\s+vendas|marketing|branding|identidade\s+visual|logotipo|logo|edição\s+de\s+vídeo|edicao\s+de\s+video|edite.{0,40}vídeo|edite.{0,40}video|video.{0,30}edit|video\s+editing|cinematic|cinematogr|color\s+grading|motion\s+graphics|animação|animacao|animation|fotografia|photo\s+editing|pesquisa\s+de\s+mercado|market\s+research|pitch\s+deck|apresentação\s+profissional|apresentacao\s+profissional|roteiro\s+de\s+vídeo|roteiro\s+de\s+video|podcast|seo|automação\s+de\s+marketing|automacao\s+de\s+marketing|3d\s+|modelagem\s+3d|design\s+de\s+interface|ui\s+design|ux\s+design|desenvolvimento\s+de\s+jogos|game\s+development)\b/i
  return specializedIntent.test(text)
}

/** Strictly parses the model's contextual decision; malformed output means no install. */
export function parseContextualSkillDecision(raw: string): ContextualSkillDecision | null {
  const cleaned = raw.trim()
    .replace(/^\x60{3}(?:json)?\s*/i, '')
    .replace(/\s*\x60{3}$/i, '')
  let value: unknown
  try { value = JSON.parse(cleaned) } catch { return null }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const item = value as Record<string, unknown>
  if (typeof item.needSkill !== 'boolean' ||
      typeof item.reason !== 'string' ||
      typeof item.expectedBenefit !== 'number' ||
      typeof item.confidence !== 'number' ||
      !Number.isFinite(item.expectedBenefit) ||
      !Number.isFinite(item.confidence) ||
      item.expectedBenefit < 0 || item.expectedBenefit > 1 ||
      item.confidence < 0 || item.confidence > 1) return null
  const searchQuery = typeof item.searchQuery === 'string' ? item.searchQuery.trim() : ''
  if (item.needSkill && (
    searchQuery.length < 3 || searchQuery.length > 120 ||
    /[\u0000-\u001f]/.test(searchQuery) ||
    item.expectedBenefit < 0.35 ||
    item.confidence < 0.72
  )) return { needSkill: false, searchQuery: '', reason: 'Benefício ou confiança insuficiente para justificar a instalação.', expectedBenefit: item.expectedBenefit, confidence: item.confidence }
  return {
    needSkill: item.needSkill,
    searchQuery: item.needSkill ? searchQuery : '',
    reason: item.reason.slice(0, 500),
    expectedBenefit: item.expectedBenefit,
    confidence: item.confidence
  }
}
