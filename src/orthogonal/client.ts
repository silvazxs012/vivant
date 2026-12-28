import { randomUUID } from 'node:crypto'

const DEFAULT_BASE_URL = 'https://www.orthogonal.com/v1'
const MAX_RESPONSE_BYTES = 1024 * 1024

type JsonObject = Record<string, unknown>

export interface OrthogonalEndpoint {
  id?: string
  path: string
  method: string
  description: string
  isPayable?: boolean
  verified: boolean
  score: number
}

export interface OrthogonalApiCandidate {
  name: string
  slug: string
  description: string
  verified: boolean
  endpoints: OrthogonalEndpoint[]
}

export interface OrthogonalEndpointDetails {
  success: boolean
  api?: { name?: string; slug?: string; description?: string; verified?: boolean }
  endpoint?: {
    path?: string
    method?: string
    description?: string
    price?: string | number
    pricingType?: string
    isPayable?: boolean
    basePrice?: number
    maxPrice?: string | number
    bodyParams?: unknown[]
    queryParams?: unknown[]
    pathParams?: unknown[]
  }
  error?: string
  code?: string
}

function getBaseUrl(): string {
  const raw = process.env.ORTHOGONAL_API_BASE_URL?.trim() || DEFAULT_BASE_URL
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('ORTHOGONAL_API_BASE_URL deve ser uma URL HTTPS válida.')
  }
  return url.toString().replace(/\/$/, '')
}

function getApiKey(): string {
  const key = process.env.ORTHOGONAL_API_KEY?.trim() || ''
  if (!/^orth_(live|test)_[A-Za-z0-9_-]{12,}$/.test(key)) {
    throw new Error('Orthogonal não configurado. Defina ORTHOGONAL_API_KEY com uma chave de teste ou produção.')
  }
  return key
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function request<T>(
  endpoint: string,
  body: JsonObject | undefined,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${getApiKey()}`,
    Accept: 'application/json',
    ...extraHeaders
  }
  const init: RequestInit = { method: body ? 'POST' : 'GET', headers, signal }
  if (body) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  const response = await fetchImpl(`${getBaseUrl()}${endpoint}`, init)
  const raw = await response.text()
  if (Buffer.byteLength(raw, 'utf8') > MAX_RESPONSE_BYTES) {
    throw new Error('Resposta Orthogonal excede o limite de 1 MB.')
  }
  let payload: unknown
  try { payload = raw ? JSON.parse(raw) : {} } catch {
    throw new Error('Orthogonal retornou uma resposta que não é JSON válido.')
  }
  if (!response.ok) {
    const data = isObject(payload) ? payload : {}
    const code = typeof data.code === 'string' ? ` (${data.code})` : ''
    const message = typeof data.error === 'string' ? data.error : `HTTP ${response.status}`
    throw new Error(`Orthogonal ${message}${code}`)
  }
  return payload as T
}

function validApiSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value)
}

export function validOrthogonalPath(value: unknown): value is string {
  return typeof value === 'string' &&
    value.length <= 300 &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !/[?#\\\u0000-\u001f]/.test(value) &&
    !value.split('/').some(part => part === '.' || part === '..')
}

export async function searchOrthogonalApis(
  prompt: string,
  limit = 5,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<OrthogonalApiCandidate[]> {
  if (typeof prompt !== 'string' || prompt.trim().length < 3 || prompt.length > 500) {
    throw new Error('A busca Orthogonal precisa ter entre 3 e 500 caracteres.')
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new Error('Limite de resultados Orthogonal inválido.')
  }
  const payload = await request<{
    success?: boolean
    results?: Array<{
      name?: string; slug?: string; description?: string; verified?: boolean
      endpoints?: Array<{
        id?: string; path?: string; method?: string; description?: string
        isPayable?: boolean; verified?: boolean; score?: number
      }>
    }>
    error?: string
  }>('/search', { prompt: prompt.trim(), limit }, signal, fetchImpl)
  if (payload.success !== true || !Array.isArray(payload.results)) {
    throw new Error(payload.error || 'Resposta de busca Orthogonal inválida.')
  }
  return payload.results.slice(0, limit).flatMap(api => {
    if (!validApiSlug(api.slug) || typeof api.name !== 'string') return []
    const endpoints = (api.endpoints || []).filter(item =>
      validOrthogonalPath(item.path) &&
      typeof item.description === 'string' &&
      typeof item.method === 'string'
    ).slice(0, 4).map(item => ({
      ...(typeof item.id === 'string' ? { id: item.id } : {}),
      path: item.path!,
      method: item.method!.toUpperCase(),
      description: item.description!.slice(0, 260),
      ...(typeof item.isPayable === 'boolean' ? { isPayable: item.isPayable } : {}),
      verified: item.verified === true,
      score: Math.max(0, Math.min(1, Number(item.score) || 0))
    }))
    if (!endpoints.length) return []
    return [{
      name: api.name.slice(0, 120),
      slug: api.slug,
      description: (api.description || '').slice(0, 260),
      verified: api.verified === true || endpoints.some(item => item.verified),
      endpoints
    }]
  })
}

export async function getOrthogonalEndpointDetails(
  api: string,
  path: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<OrthogonalEndpointDetails> {
  if (!validApiSlug(api) || !validOrthogonalPath(path)) {
    throw new Error('API ou caminho de endpoint Orthogonal inválido.')
  }
  const payload = await request<OrthogonalEndpointDetails>(
    '/details', { api, path }, signal, fetchImpl
  )
  if (payload.success !== true || !payload.endpoint) {
    throw new Error(payload.error || 'Orthogonal não retornou os detalhes do endpoint.')
  }
  return payload
}

function parseUsd(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
  if (typeof value !== 'string') return null
  const match = value.match(/\$\s*([0-9]+(?:\.[0-9]+)?)/)
  if (match) return Number(match[1])
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null
}

function hasSideEffectRisk(path: string, description: string): boolean {
  return /\b(send|create|delete|update|publish|book|cancel|purchase|buy|charge|transfer|write|post|message|email|invite|upload|submit|subscribe|unsubscribe|remove|modify)\b/i
    .test(`${path} ${description}`)
}

export async function runOrthogonalApi(
  input: { api: string; path: string; body?: JsonObject; query?: JsonObject },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<JsonObject> {
  if (!validApiSlug(input.api) || !validOrthogonalPath(input.path)) {
    throw new Error('API ou caminho de endpoint Orthogonal inválido.')
  }
  if (input.body !== undefined && !isObject(input.body)) {
    throw new Error('O corpo da chamada precisa ser um objeto JSON.')
  }
  if (input.query !== undefined && !isObject(input.query)) {
    throw new Error('Os parâmetros de consulta precisam ser um objeto JSON.')
  }
  if (Buffer.byteLength(JSON.stringify(input.body ?? input.query ?? {}), 'utf8') > 16000) {
    throw new Error('Os argumentos da chamada Orthogonal excedem 16 KB.')
  }

  const details = await getOrthogonalEndpointDetails(input.api, input.path, signal, fetchImpl)
  const endpoint = details.endpoint!
  const verified = details.api?.verified === true || (endpoint as { verified?: boolean }).verified === true
  if (!verified && process.env.ORTHOGONAL_ALLOW_UNVERIFIED_APIS !== 'true') {
    throw new Error('Endpoint Orthogonal não verificado; execução bloqueada por segurança.')
  }
  const payable = endpoint.isPayable !== false
  const maxPrice = parseUsd(endpoint.maxPrice) ??
    parseUsd(endpoint.price) ??
    (typeof endpoint.basePrice === 'number' ? endpoint.basePrice : null)
  const isDynamic = endpoint.pricingType === 'dynamic' ||
    (typeof endpoint.price === 'string' && endpoint.price.toLowerCase() === 'dynamic')

  if (payable) {
    if (process.env.ORTHOGONAL_ALLOW_PAID_CALLS !== 'true') {
      throw new Error('Chamada paga bloqueada. Ative ORTHOGONAL_ALLOW_PAID_CALLS=true após configurar sua conta e seus limites de gastos.')
    }
    if (maxPrice === null || (isDynamic && endpoint.maxPrice === undefined)) {
      throw new Error('Preço máximo não informado pelo Orthogonal; chamada paga bloqueada por segurança.')
    }
    const cap = Number(process.env.ORTHOGONAL_MAX_CALL_USD || '0.05')
    if (!Number.isFinite(cap) || cap <= 0 || maxPrice > cap) {
      throw new Error(`Preço máximo estimado US$${maxPrice.toFixed(4)} excede o limite por chamada US$${Number.isFinite(cap) ? cap.toFixed(4) : 'inválido'}.`)
    }
  }

  if (hasSideEffectRisk(input.path, endpoint.description || '') &&
      process.env.ORTHOGONAL_ALLOW_SIDE_EFFECTS !== 'true') {
    throw new Error('Ação externa com possível efeito colateral bloqueada. Exige ORTHOGONAL_ALLOW_SIDE_EFFECTS=true.')
  }

  const requestBody: JsonObject = { api: input.api, path: input.path }
  if (input.body !== undefined) requestBody.body = input.body
  if (input.query !== undefined) requestBody.query = input.query
  const payload = await request<JsonObject>(
    '/run', requestBody, signal, fetchImpl,
    { 'Idempotency-Key': createOrthogonalIdempotencyKey() }
  )
  if (payload.success !== true) {
    throw new Error(typeof payload.error === 'string' ? payload.error : 'A chamada Orthogonal falhou.')
  }
  const serializedData = JSON.stringify(payload.data ?? null)
  const dataBytes = Buffer.byteLength(serializedData, 'utf8')
  return {
    success: true,
    api: input.api,
    path: input.path,
    priceCents: typeof payload.priceCents === 'number' ? payload.priceCents : null,
    requestId: typeof payload.requestId === 'string' ? payload.requestId : null,
    ...(dataBytes <= 6000
      ? { data: payload.data ?? null }
      : { truncated: true, dataPreview: serializedData.slice(0, 5000) })
  }
}

export function createOrthogonalIdempotencyKey(): string {
  return randomUUID()
}
