import type { ToolDefinition } from './registry.js'

interface TavilyResult {
  title?: unknown
  url?: unknown
  content?: unknown
  score?: unknown
  published_date?: unknown
}

interface TavilyResponse {
  results?: TavilyResult[]
}

function validSearchInput(
  input: unknown
): input is Record<string, unknown> {
  if (
    typeof input !== 'object' ||
    input === null ||
    Array.isArray(input)
  ) return false

  const value = input as Record<string, unknown>
  const keys = Object.keys(value)

  if (keys.some(key => !['query', 'max_results'].includes(key)))
    return false

  if (
    typeof value.query !== 'string' ||
    value.query.trim().length < 2 ||
    value.query.length > 400
  ) return false

  if (
    value.max_results !== undefined &&
    (!Number.isInteger(value.max_results) ||
      (value.max_results as number) < 1 ||
      (value.max_results as number) > 5)
  ) return false

  return true
}

export function createTavilySearchTool(
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch
): ToolDefinition {
  return {
    name: 'web.search',
    description: 'Pesquisa informações atuais na internet usando Tavily.',
    agents: ['research', 'reasoning', 'audit'],
    timeoutMs: 5000,
    validate: validSearchInput,

    execute: async ({ query, max_results }, signal) => {
      if (!apiKey?.trim())
        throw new Error('Pesquisa web não configurada: TAVILY_API_KEY ausente.')

      let response: Response

      try {
        response = await fetcher(
          'https://api.tavily.com/search',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              api_key: apiKey,
              query,
              search_depth: 'basic',
              max_results: max_results ?? 5,
              include_answer: false,
              include_raw_content: false
            }),
            signal: signal
              ? AbortSignal.any([signal, AbortSignal.timeout(4500)])
              : AbortSignal.timeout(4500)
          }
        )
      } catch {
        throw new Error('Falha ao conectar ao serviço de pesquisa.')
      }

      if (response.status === 401 || response.status === 403)
        throw new Error('Chave de pesquisa inválida ou sem autorização.')

      if (response.status === 429)
        throw new Error('Limite de pesquisas atingido no provedor.')

      if (!response.ok)
        throw new Error(`Serviço de pesquisa indisponível (${response.status}).`)

      let data: TavilyResponse

      try {
        data = await response.json() as TavilyResponse
      } catch {
        throw new Error('Resposta inválida do serviço de pesquisa.')
      }

      if (!Array.isArray(data.results))
        throw new Error('Formato de resposta inesperado do serviço de pesquisa.')

      const results = data.results.slice(0, 5).map(result => ({
        title: typeof result.title === 'string'
          ? result.title.slice(0, 160) : '',
        url: typeof result.url === 'string'
          ? result.url.slice(0, 600) : '',
        content: typeof result.content === 'string'
          ? result.content.slice(0, 400) : '',
        score: typeof result.score === 'number'
          ? result.score : null,
        publishedDate: typeof result.published_date === 'string'
          ? result.published_date.slice(0, 30) : null
      })).filter(result =>
        result.title.length > 0 &&
        /^https?:\/\//u.test(result.url)
      )

      return {
        provider: 'tavily',
        query,
        resultCount: results.length,
        results
      }
    }
  }
}
