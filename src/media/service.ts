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
  kind: 'image' | 'video'
): boolean {
  const allowed = kind === 'image'
    ? ['image/jpeg', 'image/png', 'image/webp']
    : ['video/mp4', 'video/mpeg', 'video/quicktime', 'video/webm']
  const maxBytes = kind === 'image' ? 10 * 1024 * 1024 : 18 * 1024 * 1024
  return allowed.includes(file.type) && file.size > 0 && file.size <= maxBytes
}

export async function generateImage(prompt: string): Promise<GeneratedImage> {
  if (!validateMediaPrompt(prompt)) throw new Error('Descreva a imagem em até 4000 caracteres.')
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error('Configure OPENAI_API_KEY para geração de imagens.')
  const model = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2.5-flare'

  const response = await fetch('https://api.openai.com/v1/images/generations', {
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
    signal: AbortSignal.timeout(120000)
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

export async function analyzeMedia(
  file: { type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> },
  kind: 'image' | 'video',
  prompt: string
): Promise<MediaAnalysis> {
  if (!validateMediaPrompt(prompt)) throw new Error('Informe uma pergunta em até 4000 caracteres.')
  if (!validateMediaFile(file, kind)) {
    throw new Error(kind === 'image'
      ? 'Envie PNG, JPEG ou WebP de até 10 MB.'
      : 'Envie MP4, MPEG, MOV ou WebM de até 18 MB.')
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) throw new Error('Configure GEMINI_API_KEY para análise multimodal.')
  const model = process.env.GEMINI_MEDIA_MODEL?.trim() || 'gemini-3.5-flash-lite'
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
      signal: AbortSignal.timeout(kind === 'video' ? 180000 : 90000)
    }
  )

  const raw = await response.text()
  let data: {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  try { data = JSON.parse(raw) as typeof data } catch {
    throw new Error('O provedor multimodal retornou uma resposta inválida.')
  }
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
