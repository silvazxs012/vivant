import { SignJWT } from 'jose'
import { createPrivateKey } from 'node:crypto'
import { mkdir, readFile, rename, writeFile, chmod } from 'node:fs/promises'
import { dirname, join } from 'node:path'

function selectionFile(): string {
  return process.env.VIVANT_GITHUB_selectionFile()?.trim() ||
    join(process.cwd(), 'data', 'github-app-selection.json')
}
const API = 'https://api.github.com'

export interface GitHubAppConfig {
  appId: string
  installationId: string
  privateKey: string
}

export interface GitHubRepository {
  id: number
  fullName: string
  private: boolean
  defaultBranch: string
  url: string
}

function normalizeConfig(env: NodeJS.ProcessEnv = process.env): GitHubAppConfig {
  const appId = env.GITHUB_APP_ID?.trim() || ''
  const installationId = env.GITHUB_APP_INSTALLATION_ID?.trim() || ''
  const privateKey = (env.GITHUB_APP_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim()
  if (!/^\d+$/.test(appId) || !/^\d+$/.test(installationId) ||
      !privateKey.includes('PRIVATE KEY-----')) {
    throw new Error('Configure GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID e GITHUB_APP_PRIVATE_KEY.')
  }
  return { appId, installationId, privateKey }
}

export function isValidRepositorySelection(ids: unknown): ids is number[] {
  return Array.isArray(ids) &&
    ids.length <= 100 &&
    ids.every(id => Number.isSafeInteger(id) && id > 0) &&
    new Set(ids).size === ids.length
}

async function createAppJwt(config: GitHubAppConfig): Promise<string> {
  const key = createPrivateKey(config.privateKey)
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({})
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(config.appId)
    .setIssuedAt(now - 30)
    .setExpirationTime(now + 8 * 60)
    .sign(key)
}

async function requestJson<T>(
  url: string,
  token: string,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {})
    }
  })
  const raw = await response.text()
  let data: unknown
  try { data = raw ? JSON.parse(raw) : {} } catch { data = {} }
  if (!response.ok) {
    throw new Error(`GitHub App API retornou HTTP ${response.status}.`)
  }
  return data as T
}

async function createInstallationToken(
  config: GitHubAppConfig,
  repositoryIds?: number[]
): Promise<string> {
  const jwt = await createAppJwt(config)
  const body: Record<string, unknown> = {
    permissions: { contents: 'read', metadata: 'read' }
  }
  if (repositoryIds) body.repository_ids = repositoryIds

  const data = await requestJson<{ token?: string }>(
    `${API}/app/installations/${config.installationId}/access_tokens`,
    jwt,
    { method: 'POST', body: JSON.stringify(body) }
  )
  if (!data.token) throw new Error('GitHub não retornou um token de instalação.')
  return data.token
}

export async function listGitHubAppRepositories(): Promise<GitHubRepository[]> {
  const config = normalizeConfig()
  const token = await createInstallationToken(config)
  const repositories: GitHubRepository[] = []

  for (let page = 1; page <= 10; page++) {
    const data = await requestJson<{
      repositories?: Array<{
        id: number
        full_name: string
        private: boolean
        default_branch: string
        html_url: string
      }>
    }>(`${API}/installation/repositories?per_page=100&page=${page}`, token)

    const items = data.repositories || []
    repositories.push(...items.map(item => ({
      id: item.id,
      fullName: item.full_name,
      private: item.private,
      defaultBranch: item.default_branch,
      url: item.html_url
    })))
    if (items.length < 100) break
    if (page === 10) throw new Error('A instalação contém mais de 1000 repositórios; refine o acesso da GitHub App.')
  }

  return repositories
}

export async function getSelectedGitHubRepositoryIds(): Promise<number[]> {
  try {
    const parsed = JSON.parse(await readFile(selectionFile(), 'utf8')) as unknown
    if (!isValidRepositorySelection(parsed)) return []
    return parsed
  } catch {
    return []
  }
}

export async function saveGitHubRepositorySelection(ids: number[]): Promise<void> {
  if (!isValidRepositorySelection(ids)) {
    throw new Error('Selecione até 100 repositórios válidos, sem duplicatas; lista vazia remove a seleção.')
  }

  const available = await listGitHubAppRepositories()
  const availableIds = new Set(available.map(repository => repository.id))
  if (ids.some(id => !availableIds.has(id))) {
    throw new Error('A seleção contém repositórios não disponíveis nesta instalação.')
  }

  await mkdir(dirname(selectionFile()), { recursive: true, mode: 0o700 })
  const temporary = `${selectionFile()}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify(ids), { flag: 'wx', mode: 0o600 })
  await chmod(temporary, 0o600)
  await rename(temporary, selectionFile())
}

export async function createSelectedRepositoriesToken(): Promise<string> {
  const ids = await getSelectedGitHubRepositoryIds()
  if (!ids.length) throw new Error('Nenhum repositório foi selecionado.')
  return createInstallationToken(normalizeConfig(), ids)
}

export function getGitHubAppStatus() {
  const config = (() => {
    try { return normalizeConfig() } catch { return null }
  })()
  return {
    configured: Boolean(config),
    installationConfigured: Boolean(config?.installationId),
    permissions: ['contents:read', 'metadata:read'],
    writesEnabled: false
  }
}

export interface GitHubSkillCandidate {
  repository: string
  path: string
  commit: string
  blobSha: string
  content: string
}

export async function discoverSelectedGitHubSkills(): Promise<GitHubSkillCandidate[]> {
  const config = normalizeConfig()
  const selectedIds = await getSelectedGitHubRepositoryIds()
  const repositories = await listGitHubAppRepositories()
  // Sem seleção explícita, a descoberta consulta todos os repositórios já concedidos à instalação.
  const selected = selectedIds.length
    ? repositories.filter(repository => selectedIds.includes(repository.id))
    : repositories
  if (!selected.length) throw new Error('A GitHub App não tem repositórios acessíveis. Confira a instalação e os repositórios concedidos.')
  const token = await createInstallationToken(config, selectedIds.length ? selectedIds : undefined)
  const candidates: GitHubSkillCandidate[] = []

  for (const repository of selected) {
    const [owner, name] = repository.fullName.split('/')
    const commitData = await requestJson<{ sha?: string }>(
      `${API}/repos/${owner}/${name}/commits/${encodeURIComponent(repository.defaultBranch)}`,
      token
    )
    const commit = commitData.sha || ''
    if (!/^[a-f0-9]{40,64}$/i.test(commit)) {
      throw new Error('GitHub retornou um commit inválido para um repositório selecionado.')
    }

    const treeData = await requestJson<{
      truncated?: boolean
      tree?: Array<{ path?: string; type?: string; mode?: string; sha?: string }>
    }>(`${API}/repos/${owner}/${name}/git/trees/${commit}?recursive=1`, token)

    if (treeData.truncated) {
      throw new Error(`Árvore de ${repository.fullName} excedeu o limite de descoberta; não será tratada como completa.`)
    }

    const manifests = (treeData.tree || []).filter(item =>
      item.type === 'blob' && item.mode !== '120000' &&
      typeof item.path === 'string' &&
      (item.path === 'SKILL.md' || item.path.endsWith('/SKILL.md')) &&
      typeof item.sha === 'string'
    )
    if (manifests.length > 25 || candidates.length + manifests.length > 50) {
      throw new Error('Limite de descoberta de skills excedido; refine os repositórios selecionados.')
    }

    for (const manifest of manifests) {
      const path = manifest.path!
      const encodedPath = path.split('/').map(encodeURIComponent).join('/')
      const file = await requestJson<{ content?: string; encoding?: string }>(
        `${API}/repos/${owner}/${name}/contents/${encodedPath}?ref=${commit}`,
        token
      )
      if (file.encoding !== 'base64' || typeof file.content !== 'string') {
        throw new Error('Não foi possível ler um manifesto de skill em formato textual.')
      }
      const content = Buffer.from(file.content.replace(/\\s/g, ''), 'base64').toString('utf8')
      if (Buffer.byteLength(content, 'utf8') > 30000) {
        throw new Error('Manifesto de skill excede 30 KB; revisão recusada.')
      }
      candidates.push({
        repository: repository.fullName,
        path,
        commit,
        blobSha: manifest.sha!,
        content
      })
    }
  }

  return candidates
}

export async function fetchSelectedGitHubSkillFiles(
  repositoryName: string,
  manifestPath: string,
  commit: string
): Promise<{ repository: string; skillPath: string; commit: string; files: Record<string, string> }> {
  const config = normalizeConfig()
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repositoryName) ||
      !/^[a-f0-9]{40,64}$/i.test(commit) ||
      !(manifestPath === 'SKILL.md' || manifestPath.endsWith('/SKILL.md')) ||
      manifestPath.startsWith('/') ||
      manifestPath.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Origem, caminho ou commit da skill inválido.')
  }

  const selectedIds = await getSelectedGitHubRepositoryIds()
  const repositories = await listGitHubAppRepositories()
  const repository = repositories.find(item =>
    item.fullName === repositoryName && (!selectedIds.length || selectedIds.includes(item.id))
  )
  if (!repository) throw new Error('O repositório não está na seleção autorizada.')

  const token = await createInstallationToken(config, [repository.id])
  const [owner, name] = repositoryName.split('/')
  const treeData = await requestJson<{
    truncated?: boolean
    tree?: Array<{ path?: string; type?: string; mode?: string; sha?: string }>
  }>(`${API}/repos/${owner}/${name}/git/trees/${commit}?recursive=1`, token)

  if (treeData.truncated) throw new Error('Árvore do commit está truncada; instalação recusada.')
  const manifest = (treeData.tree || []).find(item =>
    item.path === manifestPath && item.type === 'blob' && item.mode !== '120000'
  )
  if (!manifest) throw new Error('O SKILL.md não existe nesse commit.')

  const skillPath = manifestPath.includes('/')
    ? manifestPath.slice(0, manifestPath.lastIndexOf('/'))
    : ''
  const prefix = skillPath ? skillPath + '/' : ''
  const allowed = (treeData.tree || []).filter(item => {
    if (item.type !== 'blob' || item.mode === '120000' || typeof item.path !== 'string') return false
    if (item.path === manifestPath) return true
    return item.path.startsWith(prefix + 'references/') &&
      item.path.endsWith('.md') &&
      !item.path.split('/').some(part => !part || part === '.' || part === '..')
  })
  if (allowed.length > 100) throw new Error('A skill contém mais de 100 arquivos documentais; instalação recusada.')

  const files: Record<string, string> = {}
  let totalBytes = 0
  for (const item of allowed) {
    const path = item.path!
    const relativePath = path === manifestPath
      ? 'SKILL.md'
      : path.slice((prefix + 'references/').length)
        ? 'references/' + path.slice((prefix + 'references/').length)
        : ''
    if (!relativePath) continue
    const encodedPath = path.split('/').map(encodeURIComponent).join('/')
    const file = await requestJson<{ content?: string; encoding?: string }>(
      `${API}/repos/${owner}/${name}/contents/${encodedPath}?ref=${commit}`,
      token
    )
    if (file.encoding !== 'base64' || typeof file.content !== 'string') continue
    const content = Buffer.from(file.content.replace(/\s/g, ''), 'base64').toString('utf8')
    totalBytes += Buffer.byteLength(content, 'utf8')
    if (totalBytes > 1024 * 1024) throw new Error('Arquivos da skill excedem 1 MB.')
    files[relativePath] = content
  }

  if (!files['SKILL.md']) throw new Error('Não foi possível ler o manifesto da skill.')
  return { repository: repositoryName, skillPath, commit, files }
}
