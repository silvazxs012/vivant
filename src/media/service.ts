function withRequestTimeout(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new Error('Operação multimodal cancelada.')
  }
}

async function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal)
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    const onAbort = () => {
      cleanup()
      reject(signal?.reason instanceof Error
        ? signal.reason
        : new Error('Operação multimodal cancelada.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()
  })
}

export interface GeneratedImage {
  mimeType: string
  base64: string
  model: string
}

export interface MediaAnalysis {
  text: string
  model: string
}

export function validateMediaPrompt(prompt: unknown): prompt is string {
  return typeof prompt === 'string' && prompt.trim().length > 0 &&
    prompt.length <= 4000
}

export function validateMediaFile(
  file: { type: string; size: number },
  kind: 'image' | 'video' | 'audio' | 'document'
): boolean {
  const allowed = kind === 'image'
    ? ['image/jpeg', 'image/png', 'image/webp']
    : kind === 'video'
      ? ['video/mp4', 'video/mpeg', 'video/quicktime', 'video/webm']
      : kind === 'audio'
        ? ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/webm', 'audio/flac']
        : ['application/pdf']
  const maxBytes = kind === 'image' ? 10 * 1024 * 1024 : kind === 'video' ? 18 * 1024 * 1024 : 20 * 1024 * 1024
  return allowed.includes(file.type) && file.size > 0 && file.size <= maxBytes
}

export async function generateImage(
  prompt: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<GeneratedImage> {
  if (!validateMediaPrompt(prompt)) throw new Error('Descreva a imagem em até 4000 caracteres.')
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error('Configure OPENAI_API_KEY para geração de imagens.')
  const model = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2.5-flare'

  throwIfAborted(signal)
  const response = await fetchImpl('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      prompt: prompt.trim(),
      size: '1024x1024',
      quality: 'medium',
      output_format: 'png',
      n: 1
    }),
    signal: withRequestTimeout(signal, 120000)
  })

  const raw = await response.text()
  let data: { data?: Array<{ b64_json?: string }> }
  try { data = JSON.parse(raw) as typeof data } catch {
    throw new Error('O provedor de imagens retornou uma resposta inválida.')
  }
  if (!response.ok) {
    throw new Error(`Falha no provedor de imagens (HTTP ${response.status}).`)
  }
  const base64 = data.data?.[0]?.b64_json
  if (typeof base64 !== 'string' || !base64) {
    throw new Error('O provedor não retornou uma imagem.')
  }
  return { mimeType: 'image/png', base64, model }
}

export async function editImage(
  file: { type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> },
  prompt: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<GeneratedImage> {
  if (!validateMediaPrompt(prompt)) {
    throw new Error('Descreva a edição em até 4000 caracteres.')
  }
  if (!validateMediaFile(file, 'image')) {
    throw new Error('Envie PNG, JPEG ou WebP de até 10 MB.')
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error('Configure OPENAI_API_KEY para edição de imagens.')
  const model = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2.5-flare'
  throwIfAborted(signal)
  const bytes = Buffer.from(await file.arrayBuffer())
  const extension = file.type === 'image/jpeg' ? 'jpg' :
    file.type === 'image/webp' ? 'webp' : 'png'
  const form = new FormData()
  form.append('model', model)
  form.append('prompt', prompt.trim())
  form.append('size', '1024x1024')
  form.append('quality', 'medium')
  form.append('output_format', 'png')
  form.append('n', '1')
  form.append('image', new Blob([bytes], { type: file.type }), `input.${extension}`)

  const response = await fetchImpl('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: withRequestTimeout(signal, 120000)
  })
  const raw = await response.text()
  let data: { data?: Array<{ b64_json?: string }> }
  try { data = JSON.parse(raw) as typeof data } catch {
    throw new Error('O provedor de edição retornou uma resposta inválida.')
  }
  if (!response.ok) {
    throw new Error(`Falha no provedor de edição de imagens (HTTP ${response.status}).`)
  }
  const base64 = data.data?.[0]?.b64_json
  if (typeof base64 !== 'string' || !base64) {
    throw new Error('O provedor não retornou a imagem editada.')
  }
  return { mimeType: 'image/png', base64, model }
}

async function parseGeminiResponse(response: Response): Promise<{
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  file?: { name?: string; uri?: string; mimeType?: string; state?: string }
  name?: string
  uri?: string
  mimeType?: string
  state?: string
}> {
  const raw = await response.text()
  try { return JSON.parse(raw) as Awaited<ReturnType<typeof parseGeminiResponse>> } catch {
    throw new Error('O provedor Gemini retornou uma resposta inválida.')
  }
}

async function analyzeMediaWithFilesApi(
  file: { type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> },
  prompt: string,
  apiKey: string,
  model: string,
  signal?: AbortSignal
): Promise<MediaAnalysis> {
  throwIfAborted(signal)
  const bytes = Buffer.from(await file.arrayBuffer())
  const start = await fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(bytes.length),
      'X-Goog-Upload-Header-Content-Type': file.type,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { displayName: `VIVANT-${file.type.split('/')[0]}-analysis` } }),
    signal: withRequestTimeout(signal, 60000)
  })
  if (!start.ok) throw new Error(`Falha ao iniciar upload de mídia (HTTP ${start.status}).`)
  const uploadUrl = start.headers.get('x-goog-upload-url')
  if (!uploadUrl) throw new Error('Gemini não retornou a URL de upload resumível.')

  const upload = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(bytes.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
      'Content-Type': file.type
    },
    body: bytes,
    signal: withRequestTimeout(signal, 120000)
  })
  if (!upload.ok) throw new Error(`Falha no upload de mídia (HTTP ${upload.status}).`)
  const uploaded = await parseGeminiResponse(upload)
  const uploadedFile = uploaded.file || uploaded
  const fileName = uploadedFile.name
  if (!fileName || !uploadedFile.uri) {
    throw new Error('Gemini não retornou os dados do arquivo enviado.')
  }

  try {
    let current = uploadedFile
    const deadline = Date.now() + 180000
    while (current.state !== 'ACTIVE') {
      if (current.state === 'FAILED') {
        throw new Error('Gemini falhou ao processar a mídia enviada.')
      }
      if (Date.now() >= deadline) {
        throw new Error('O processamento da mídia excedeu três minutos.')
      }
      await abortableDelay(3000, signal)
      const statusResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/${fileName}`,
        {
          headers: { 'x-goog-api-key': apiKey },
          signal: withRequestTimeout(signal, 30000)
        }
      )
      if (!statusResponse.ok) {
        throw new Error(`Falha ao consultar processamento do mídia (HTTP ${statusResponse.status}).`)
      }
      const status = await parseGeminiResponse(statusResponse)
      current = status.file || status
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: prompt.trim() },
              { fileData: { fileUri: current.uri || uploadedFile.uri, mimeType: current.mimeType || file.type } }
            ]
          }],
          generationConfig: { temperature: 0.2 }
        }),
        signal: withRequestTimeout(signal, 180000)
      }
    )
    const data = await parseGeminiResponse(response)
    if (!response.ok) {
      throw new Error(`Falha na análise da mídia (HTTP ${response.status}).`)
    }
    const text = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('\n')
      .trim()
    if (!text) throw new Error('Gemini não retornou uma análise em texto.')
    return { text, model }
  } finally {
    try {
      await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}`, {
        method: 'DELETE',
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(15000)
      })
    } catch {
      // Gemini expires uploaded files automatically; deletion is best-effort.
    }
  }
}

export async function analyzeMedia(
  file: { type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> },
  kind: 'image' | 'video' | 'audio' | 'document',
  prompt: string,
  signal?: AbortSignal
): Promise<MediaAnalysis> {
  if (!validateMediaPrompt(prompt)) throw new Error('Informe uma pergunta em até 4000 caracteres.')
  if (!validateMediaFile(file, kind)) {
    throw new Error(kind === 'image'
      ? 'Envie PNG, JPEG ou WebP de até 10 MB.'
      : kind === 'video'
        ? 'Envie MP4, MPEG, MOV ou WebM de até 18 MB.'
        : kind === 'audio'
          ? 'Envie MP3, WAV, M4A, AAC, OGG, WebM ou FLAC de até 20 MB.'
          : 'Envie um PDF de até 20 MB para análise.')
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) throw new Error('Configure GEMINI_API_KEY para análise multimodal.')
  const model = process.env.GEMINI_MEDIA_MODEL?.trim() || 'gemini-3.8-flash'

  if (kind !== 'image') {
    return analyzeMediaWithFilesApi(file, prompt, apiKey, model, signal)
  }

  throwIfAborted(signal)
  const bytes = Buffer.from(await file.arrayBuffer())
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { text: prompt.trim() },
            { inlineData: { mimeType: file.type, data: bytes.toString('base64') } }
          ]
        }],
        generationConfig: { temperature: 0.2 }
      }),
      signal: withRequestTimeout(signal, 90000)
    }
  )

  const data = await parseGeminiResponse(response)
  if (!response.ok) {
    throw new Error(`Falha na análise multimodal (HTTP ${response.status}).`)
  }
  const text = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || '')
    .join('\n')
    .trim()
  if (!text) throw new Error('O provedor não retornou uma análise em texto.')
  return { text, model }
}
