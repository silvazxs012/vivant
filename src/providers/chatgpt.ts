import {
  readEncryptedCredentials,
  decryptCredentials,
  saveCredentials,
  type ChatGPTCredentials
} from '../chatgpt/security.js'
import type { AIProvider, GenerateOptions, GenerateResult } from './types.js'

let unlocked: {
  password: string
  credentials: ChatGPTCredentials
} | null = null

async function getCredentials() {
  if (!unlocked) {
    throw new Error(
      'ChatGPT bloqueado. Desbloqueie as credenciais ao iniciar a VIVANT.'
    )
  }
  return unlocked
}

export async function unlockChatGPTProvider(password: string): Promise<void> {
  const encrypted = await readEncryptedCredentials()
  const credentials = decryptCredentials(encrypted, password)
  if (!credentials.scopes.includes('chatgpt.tokens.use.direct')) {
    throw new Error('A conta não concedeu a permissão de uso do plano ChatGPT.')
  }
  if (!credentials.client_id || !credentials.subject || !credentials.refresh_token) {
    throw new Error('O arquivo de credenciais não contém uma conexão válida.')
  }
  unlocked = { password, credentials }
}

export function isChatGPTUnlocked(): boolean {
  return unlocked !== null
}

async function refreshIfNeeded(current: Awaited<ReturnType<typeof getCredentials>>, signal?: AbortSignal) {
  if (current.credentials.expires_at > Date.now() + 60_000) return

  const response = await fetch('https://auth.openai.com/api/accounts/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: current.credentials.client_id,
      refresh_token: current.credentials.refresh_token,
      resource: 'https://api.openai.com/v1'
    }),
    signal
  })

  const data = await response.json() as Record<string, any>
  if (!response.ok) throw new Error(`Falha ao renovar acesso: HTTP ${response.status}`)

  const scopes = String(data.scope || current.credentials.scopes.join(' ')).split(/\s+/).filter(Boolean)
  if (!scopes.includes('chatgpt.tokens.use.direct')) {
    throw new Error('A renovação não manteve a permissão de uso do plano ChatGPT.')
  }
  if (typeof data.access_token !== 'string' || !data.access_token) {
    throw new Error('A renovação não retornou um token de acesso válido.')
  }

  current.credentials = {
    ...current.credentials,
    access_token: data.access_token,
    refresh_token: data.refresh_token || current.credentials.refresh_token,
    id_token: data.id_token || current.credentials.id_token,
    scopes,
    expires_at: Date.now() + Number(data.expires_in || 3600) * 1000
  }

  await saveCredentials(current.credentials, current.password)
}

let cachedAutoModel: { model: string; expiresAt: number } | null = null
let modelSelectionPromise: Promise<string> | null = null

async function selectModel(headers: Record<string, string>, configured: string, signal?: AbortSignal) {
  if (configured !== 'auto') return configured

  if (cachedAutoModel && cachedAutoModel.expiresAt > Date.now()) {
    return cachedAutoModel.model
  }

  if (modelSelectionPromise) return modelSelectionPromise

  modelSelectionPromise = (async () => {
  const response = await fetch('https://api.openai.com/v1/models', { headers, signal })
  const raw = await response.text()
  if (!response.ok) {
    throw new Error(`Falha ao listar modelos: HTTP ${response.status} ${raw.slice(0, 500)}`)
  }

  const data = JSON.parse(raw) as {
    models?: Array<{ slug?: string; visibility?: string }>
  }

  const model = data.models?.find(item =>
    item.visibility === 'list' && typeof item.slug === 'string'
  )?.slug

  if (!model) throw new Error('Nenhum modelo visível disponível nesta conta.')

  cachedAutoModel = {
    model,
    expiresAt: Date.now() + 30 * 60 * 1000
  }

  return model
  })()

  try {
    return await modelSelectionPromise
  } finally {
    modelSelectionPromise = null
  }
}

export class ChatGPTProvider implements AIProvider {
  name = 'chatgpt'
  model = process.env.CHATGPT_MODEL || 'auto'

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const timeoutMs = Number.isInteger(options.timeoutMs) && (options.timeoutMs || 0) >= 1000
      ? Math.min(options.timeoutMs || 60000, 180000)
      : 60000
    const requestSignal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)
    const current = await getCredentials()
    await refreshIfNeeded(current, requestSignal)

    const headers = {
      Authorization: `Bearer ${current.credentials.access_token}`,
      'Content-Type': 'application/json'
    }

    const selectedModel = await selectModel(headers, this.model, requestSignal)
    const body: Record<string, unknown> = {
      model: selectedModel,
      input: [{ role: 'user', content: [{ type: 'input_text', text: options.message }] }],
      store: false,
      stream: true,
      ...(options.maxTokens ? { max_output_tokens: options.maxTokens } : {})
    }

    if (options.system) body.instructions = options.system
    // Responses API supports sampling controls for non-reasoning models.
    // Reasoning models reject temperature/top_p overrides.
    if (!/^(gpt-5|o[1-9])/i.test(selectedModel)) {
      if (options.temperature !== undefined) body.temperature = options.temperature
      if (options.topP !== undefined) body.top_p = options.topP
    }
    // Reasoning effort is supported by reasoning-capable model families.
    // Do not send it to older/general models that may reject the parameter.
    if (options.reasoningEffort && /^(gpt-5|o[1-9])/i.test(selectedModel)) {
      body.reasoning = { effort: options.reasoningEffort }
    }
    if (options.responseFormat === 'json') {
      body.text = { format: { type: 'json_object' } }
    }

    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: requestSignal
    })

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`ChatGPT HTTP ${response.status}: ${error.slice(0, 1000)}`)
    }

    if (!response.body) throw new Error('Resposta sem fluxo de dados.')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let result = ''
    let completed = false
    let incomplete = false
    let finishReason = 'UNKNOWN'

    const processEvent = (event: string) => {
      const line = event.split('\n').find(item => item.startsWith('data:'))
      if (!line) return

      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') return

      const data = JSON.parse(payload) as Record<string, any>

      if (data.type === 'response.output_text.delta') {
        result += String(data.delta || '')
      } else if (data.type === 'response.incomplete') {
        incomplete = true
        finishReason = String(
          data.response?.incomplete_details?.reason ?? 'incomplete'
        )
      } else if (data.type === 'response.failed' || data.type === 'error') {
        throw new Error(
          `Fluxo ChatGPT falhou: ${String(data.error?.message ?? data.type).slice(0, 500)}`
        )
      } else if (data.type === 'response.completed') {
        completed = true
        finishReason = 'completed'
      }
    }

    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split('\n\n')
        buffer = events.pop() || ''

        for (const event of events) processEvent(event)
      }

      buffer += decoder.decode()
      if (buffer.trim()) processEvent(buffer)
    } finally {
      reader.releaseLock()
    }

    if (!completed && !incomplete) {
      incomplete = true
      finishReason = 'stream_ended_without_terminal_event'
    }

    if (!result.trim()) {
      throw new Error(`ChatGPT retornou resposta vazia. finish_reason=${finishReason}`)
    }

    return {
      text: result.trim(),
      provider: this.name,
      model: selectedModel,
      finishReason,
      incomplete
    }
  }
}
