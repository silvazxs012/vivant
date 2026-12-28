export interface PublicSkillCandidate {
  repository: string
  repositoryUrl: string
  path: string
  name: string
  description: string
  version: string
  stars: number
  manifestUrl: string
  riskWarnings: string[]
  reviewRequired: true
}

interface GitHubRepositorySearch {
  items?: Array<{
    full_name?: string
    html_url?: string
    default_branch?: string
    stargazers_count?: number
  }>
}

interface GitHubTree {
  truncated?: boolean
  tree?: Array<{
    path?: string
    type?: string
    mode?: string
  }>
}

const API = 'https://api.github.com'
const MAX_QUERY_LENGTH = 120
const MAX_REPOSITORIES = 8
const MAX_SKILLS_PER_REPOSITORY = 3
const MAX_RESULTS = 15
const MAX_MANIFEST_BYTES = 30_000

function parseManifest(content: string): {
  name: string
  description: string
  version: string
} | null {
  if (Buffer.byteLength(content, 'utf8') > MAX_MANIFEST_BYTES) return null
  const match = content.match(/^---\\r?\n([\\s\\S]*?)\\r?\n---(?:\\r?\n|$)/)
  if (!match) return null

  const fields: Record<string, string> = {}
  for (const line of match[1].split(/\\r?\n/)) {
    const item = line.match(/^([a-zA-Z][a-zA-Z0-9_-]*):\\s*(.*)$/)
    if (item) fields[item[1]] = item[2].trim().replace(/^['"]|['"]$/g, '')
  }

  const name = fields.name || ''
  const description = fields.description || ''
  const version = fields.version || '1.0.0'
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return null
  if (!description || description.length > 1024) return null
  if (!/^\\d+\\.\\d+\\.\\d+$/.test(version)) return null
  return { name, description, version }
}

function inspectInstructions(content: string): string[] {
  const warnings: string[] = []
  const checks: Array<[RegExp, string]> = [
    [/\\b(curl|wget)\\b.{0,100}\\|\\s*(sh|bash)|\\b(sh|bash)\\s+-c\\b/i,
      'Contém instruções para executar comandos remotos ou shell.'],
    [/\\b(sudo|chmod\\s+777|rm\\s+-rf)\\b/i,
      'Contém comandos potencialmente destrutivos ou privilegiados.'],
    [/\\b(api[_ -]?key|access[_ -]?token|password|secret|private[_ -]?key)\\b/i,
      'Menciona credenciais; verifique se solicita exposição de segredos.'],
    [/\\b(disable|bypass)\\b.{0,60}\\b(security|safety|permission|authentication)\\b/i,
      'Pode instruir a contornar controles de segurança.'],
    [/\\b(eval\\s*\\(|new Function\\s*\\()/i,
      'Contém padrões de execução dinâmica de código.']
  ]
  for (const [pattern, warning] of checks) {
    if (pattern.test(content)) warnings.push(warning)
  }
  return warnings
}

async function githubJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'VIVANT-Skill-Discovery'
    },
    signal
  })
  if (!response.ok) {
    if (response.status === 403 || response.status === 429) {
      throw new Error('Limite de pesquisa do GitHub atingido. Tente novamente mais tarde.')
    }
    throw new Error(`GitHub respondeu HTTP ${response.status} durante a descoberta.`)
  }
  return await response.json() as T
}

export function validateSkillSearchQuery(query: unknown): query is string {
  return typeof query === 'string' &&
    query.trim().length >= 2 &&
    query.trim().length <= MAX_QUERY_LENGTH &&
    !/[\\u0000-\\u001f]/.test(query)
}

export async function discoverPublicSkills(
  query: string,
  fetchImpl: typeof fetch = fetch
): Promise<PublicSkillCandidate[]> {
  if (!validateSkillSearchQuery(query)) {
    throw new Error('Informe uma busca entre 2 e 120 caracteres.')
  }

  const searchUrl = new URL(`${API}/search/repositories`)
  searchUrl.searchParams.set('q', `${query.trim()} skill in:name,description,readme`)
  searchUrl.searchParams.set('sort', 'stars')
  searchUrl.searchParams.set('order', 'desc')
  searchUrl.searchParams.set('per_page', String(MAX_REPOSITORIES))

  // Keep the injected fetch local to this call so tests can run without network access.
  const request = async <T>(url: string): Promise<T> => {
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'VIVANT-Skill-Discovery'
      },
      signal: AbortSignal.timeout(12000)
    })
    if (!response.ok) {
      if (response.status === 403 || response.status === 429) {
        throw new Error('Limite de pesquisa do GitHub atingido. Tente novamente mais tarde.')
      }
      throw new Error(`GitHub respondeu HTTP ${response.status} durante a descoberta.`)
    }
    return await response.json() as T
  }

  const search = await request<GitHubRepositorySearch>(searchUrl.toString())
  const repositories = (search.items || []).filter(item =>
    typeof item.full_name === 'string' &&
    /^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(item.full_name) &&
    typeof item.default_branch === 'string'
  ).slice(0, MAX_REPOSITORIES)

  const results: PublicSkillCandidate[] = []
  for (const repository of repositories) {
    const fullName = repository.full_name!
    const branch = repository.default_branch!
    const treeUrl = `${API}/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`
    const tree = await request<GitHubTree>(treeUrl)
    if (tree.truncated) continue

    const manifests = (tree.tree || [])
      .filter(item => item.type === 'blob' && item.mode !== '120000' &&
        typeof item.path === 'string' &&
        (item.path === 'SKILL.md' || item.path.endsWith('/SKILL.md')))
      .slice(0, MAX_SKILLS_PER_REPOSITORY)

    for (const manifest of manifests) {
      const path = manifest.path!
      const rawUrl = `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(branch)}/${path.split('/').map(encodeURIComponent).join('/')}`
      const response = await fetchImpl(rawUrl, {
        headers: { 'User-Agent': 'VIVANT-Skill-Discovery' },
        signal: AbortSignal.timeout(12000)
      })
      if (!response.ok) continue
      const text = await response.text()
      const metadata = parseManifest(text)
      if (!metadata) continue

      results.push({
        repository: fullName,
        repositoryUrl: repository.html_url || `https://github.com/${fullName}`,
        path: path === 'SKILL.md' ? '' : path.slice(0, -'/SKILL.md'.length),
        ...metadata,
        stars: Math.max(0, Number(repository.stargazers_count) || 0),
        manifestUrl: rawUrl,
        riskWarnings: inspectInstructions(text),
        reviewRequired: true
      })
      if (results.length >= MAX_RESULTS) return results
    }
  }
  return results.sort((a, b) => b.stars - a.stars)
}
