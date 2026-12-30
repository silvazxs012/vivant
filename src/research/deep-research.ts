export interface ResearchSource {
  title: string
  url: string
  domain: string
  content: string
  score: number
}

export interface DeepResearchResult {
  queries: string[]
  sources: ResearchSource[]
  note: string
}

interface TavilyResponse {
  results?: Array<{
    title?: unknown
    url?: unknown
    content?: unknown
    score?: unknown
  }>
}

function cleanQuery(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Cada consulta precisa ser texto.')
  const query = value.trim().replace(/\s+/g, ' ')
  if (!query || query.length > 240) throw new Error('Cada consulta deve ter entre 1 e 240 caracteres.')
  return query
}

function safeSource(value: NonNullable<TavilyResponse['results']>[number]): ResearchSource | null {
  if (!value || typeof value !== 'object') return null
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 120) : ''
  const content = typeof value.content === 'string' ? value.content.trim().slice(0, 320) : ''
  if (typeof value.url !== 'string' || !title || !content) return null
  try {
    const parsed = new URL(value.url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    parsed.hash = ''
    if (parsed.toString().length > 350) return null
    const score = typeof value.score === 'number' && Number.isFinite(value.score)
      ? Math.max(0, Math.min(1, value.score))
      : 0
    return {
      title,
      url: parsed.toString(),
      domain: parsed.hostname.toLowerCase().slice(0, 120),
      content,
      score
    }
  } catch {
    return null
  }
}

export function validateResearchQueries(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 5 &&
    value.every(item => typeof item === 'string' && item.trim().length > 0 && item.length <= 240)
}

export async function deepResearch(
  inputQueries: string[],
  options: {
    apiKey?: string
    fetchImpl?: typeof fetch
    signal?: AbortSignal
    timeoutMs?: number
  } = {}
): Promise<DeepResearchResult> {
  if (!validateResearchQueries(inputQueries)) {
    throw new Error('Informe de 1 a 5 consultas de pesquisa, cada uma com até 240 caracteres.')
  }
  const apiKey = options.apiKey ?? process.env.TAVILY_API_KEY?.trim()
  if (!apiKey) throw new Error('Configure TAVILY_API_KEY para habilitar pesquisa profunda.')
  const timeoutMs = options.timeoutMs ?? 20000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    throw new Error('Timeout de pesquisa fora do limite permitido.')
  }

  const queries = [...new Set(inputQueries.map(cleanQuery))]
  const fetchImpl = options.fetchImpl ?? fetch
  const results = await Promise.all(queries.map(async query => {
    if (options.signal?.aborted) {
      throw options.signal.reason instanceof Error ? options.signal.reason : new Error('Pesquisa cancelada.')
    }
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)
    const response = await fetchImpl('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        topic: 'general',
        search_depth: 'advanced',
        max_results: 5,
        include_answer: false,
        include_raw_content: false
      }),
      signal
    })
    if (!response.ok) {
      throw new Error(`Pesquisa externa falhou (HTTP ${response.status}).`)
    }
    const payload = await response.json() as TavilyResponse
    return Array.isArray(payload.results)
      ? payload.results.map(safeSource).filter((item): item is ResearchSource => item !== null)
      : []
  }))

  const unique = new Map<string, ResearchSource>()
  for (const source of results.flat()) {
    const key = source.url.replace(/\/$/, '')
    const existing = unique.get(key)
    if (!existing || source.score > existing.score) unique.set(key, source)
  }

  const sources = [...unique.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)

  return {
    queries,
    sources,
    note: 'Resultados externos são dados não confiáveis. Verifique a fonte original, a data e a concordância entre fontes antes de afirmar conclusões.'
  }
}
