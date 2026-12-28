import type { ToolRegistry } from '../tools/registry.js'
import {
  getOrthogonalEndpointDetails,
  runOrthogonalApi,
  searchOrthogonalApis,
  validOrthogonalPath
} from './client.js'

const AGENTS = ['reasoning', 'research', 'programming', 'communication', 'audit', 'synthesis', 'media']

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value)
}

export function registerOrthogonalTools(registry: ToolRegistry): void {
  registry.register({
    name: 'orthogonal.api.search',
    description: 'Pesquisa semanticamente o catálogo oficial Orthogonal para encontrar APIs e endpoints. A pesquisa não executa chamadas pagas. Input: { "prompt": "o que a tarefa precisa fazer" }.',
    agents: AGENTS,
    timeoutMs: 30000,
    validate: (input): input is Record<string, unknown> =>
      isObject(input) && Object.keys(input).length === 1 &&
      typeof input.prompt === 'string' && input.prompt.trim().length >= 3 &&
      input.prompt.length <= 500,
    execute: async ({ prompt }, signal) => ({
      source: 'Orthogonal API catalog',
      results: await searchOrthogonalApis(prompt as string, 5, signal)
    })
  })

  registry.register({
    name: 'orthogonal.api.details',
    description: 'Consulta parâmetros, método, verificação e preço de um endpoint Orthogonal antes de executá-lo. Input: { "api": "slug", "path": "/endpoint" }.',
    agents: AGENTS,
    timeoutMs: 20000,
    validate: (input): input is Record<string, unknown> =>
      isObject(input) && Object.keys(input).length === 2 &&
      validSlug(input.api) && validOrthogonalPath(input.path),
    execute: async ({ api, path }, signal) =>
      getOrthogonalEndpointDetails(api as string, path as string, signal)
  })

  registry.register({
    name: 'orthogonal.api.run',
    description: 'Executa um endpoint Orthogonal somente após consultar os detalhes e aplicar os limites de preço e permissões configurados pelo proprietário. Pode consumir créditos. Input: { "api": "slug", "path": "/endpoint", "body": {}, "query": {} } (body e query são opcionais).',
    agents: AGENTS,
    timeoutMs: 120000,
    validate: (input): input is Record<string, unknown> => {
      if (!isObject(input)) return false
      const keys = Object.keys(input)
      if (keys.some(key => !['api', 'path', 'body', 'query'].includes(key))) return false
      if (!keys.includes('api') || !keys.includes('path') ||
          !validSlug(input.api) || !validOrthogonalPath(input.path)) return false
      if (input.body !== undefined && !isObject(input.body)) return false
      if (input.query !== undefined && !isObject(input.query)) return false
      return Buffer.byteLength(JSON.stringify(input.body ?? input.query ?? {}), 'utf8') <= 16000
    },
    execute: async ({ api, path, body, query }, signal) => runOrthogonalApi({
      api: api as string,
      path: path as string,
      ...(body ? { body: body as Record<string, unknown> } : {}),
      ...(query ? { query: query as Record<string, unknown> } : {})
    }, signal)
  })
}
