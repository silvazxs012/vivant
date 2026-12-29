import type { ToolRegistry } from './registry.js'
import type { WorkspaceStore } from '../workspace/store.js'
import { createArtifactDownloadUrl } from '../artifacts/links.js'
import { createDocument } from '../documents/service.js'
import { analyzeMedia, editImage, generateImage, validateMediaPrompt } from '../media/service.js'
import { addAudioToVideo, editVideo, generateVideo, validateVideoEdit } from '../media/video.js'
import { editAudio, validateAudioEdit } from '../media/audio-edit.js'
import { generateVoice, validateVoiceRequest } from '../media/voice.js'

const MEDIA_AGENTS = ['media', 'reasoning', 'communication', 'programming', 'synthesis']
const ARTIFACT_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key))
}

function validArtifactRequest(
  input: unknown,
  extra: string[] = []
): input is Record<string, unknown> {
  return object(input) && exactKeys(input, ['artifactId', ...extra]) &&
    typeof input.artifactId === 'string' && ARTIFACT_ID.test(input.artifactId)
}

function asFile(artifact: NonNullable<ReturnType<WorkspaceStore['getArtifact']>>) {
  return {
    type: artifact.mimeType,
    size: artifact.bytes,
    arrayBuffer: async () => Uint8Array.from(artifact.content).buffer
  }
}

export function registerMediaTools(
  registry: ToolRegistry,
  workspace: WorkspaceStore,
  workspaceId: string
): void {
  const save = (filename: string, mimeType: string, base64: string) => {
    const bytes = Buffer.from(base64, 'base64')
    const artifact = workspace.createArtifact(workspaceId, filename, mimeType, bytes)
    const downloadUrl = createArtifactDownloadUrl(workspaceId, artifact.id)
    return {
      ...artifact,
      downloadUrl,
      markdownLink: downloadUrl ? `[Baixar ${artifact.filename}](${downloadUrl})` : null
    }
  }

  registry.register({
    name: 'documents.create',
    description: 'Cria PDF, DOCX, PPTX ou XLSX e salva o arquivo na conversa.',
    agents: MEDIA_AGENTS,
    timeoutMs: 15000,
    validate: (input): input is Record<string, unknown> =>
      object(input) && exactKeys(input, ['title', 'content', 'format']) &&
      typeof input.title === 'string' && typeof input.content === 'string' &&
      ['pdf', 'docx', 'pptx', 'xlsx'].includes(String(input.format)),
    execute: input => {
      const document = createDocument(input.title, input.content, input.format)
      return save(document.filename, document.mimeType, document.base64)
    }
  })

  registry.register({
    name: 'audio.voice.generate',
    description: 'Gera uma narração WAV com voz Realtime e salva na conversa.',
    agents: MEDIA_AGENTS,
    timeoutMs: 120000,
    validate: (input): input is Record<string, unknown> => validateVoiceRequest(input),
    execute: async (input, signal) => {
      const audio = await generateVoice(input, undefined, signal)
      return save(audio.filename, audio.mimeType, audio.base64)
    }
  })

  registry.register({
    name: 'image.generate',
    description: 'Gera uma imagem PNG por IA e salva na conversa.',
    agents: MEDIA_AGENTS,
    timeoutMs: 120000,
    validate: (input): input is Record<string, unknown> =>
      object(input) && exactKeys(input, ['prompt']) && validateMediaPrompt(input.prompt),
    execute: async (input, signal) => {
      const image = await generateImage(input.prompt as string, signal)
      return save('vivant-imagem.png', image.mimeType, image.base64)
    }
  })

  registry.register({
    name: 'video.generate',
    description: 'Gera vídeo MP4 por IA e salva na conversa.',
    agents: ['media', 'reasoning', 'synthesis'],
    timeoutMs: 720000,
    validate: (input): input is Record<string, unknown> =>
      object(input) && exactKeys(input, ['prompt']) && validateMediaPrompt(input.prompt),
    execute: async (input, signal) => {
      const video = await generateVideo(input.prompt as string, fetch, signal)
      return save(video.filename, video.mimeType, video.base64)
    }
  })

  registry.register({
    name: 'image.edit',
    description: 'Edita uma imagem anexada à conversa.',
    agents: ['media', 'reasoning', 'synthesis'],
    timeoutMs: 120000,
    validate: (input): input is Record<string, unknown> =>
      validArtifactRequest(input, ['prompt']) && validateMediaPrompt(input.prompt),
    execute: async (input, signal) => {
      const artifact = workspace.getArtifact(workspaceId, input.artifactId as string)
      if (!artifact) throw new Error('Imagem anexada não encontrada nesta conversa.')
      const image = await editImage(asFile(artifact), input.prompt as string, fetch, signal)
      return save('vivant-imagem-editada.png', image.mimeType, image.base64)
    }
  })

  registry.register({
    name: 'video.edit',
    description: 'Edita vídeo anexado: corte, conversão, remoção de áudio ou velocidade.',
    agents: ['media', 'reasoning', 'synthesis'],
    timeoutMs: 150000,
    validate: (input): input is Record<string, unknown> =>
      validArtifactRequest(input, ['edit']) && validateVideoEdit(input.edit),
    execute: async (input, signal) => {
      const artifact = workspace.getArtifact(workspaceId, input.artifactId as string)
      if (!artifact) throw new Error('Vídeo anexado não encontrado nesta conversa.')
      const video = await editVideo(asFile(artifact), input.edit, undefined, signal)
      return save(video.filename, video.mimeType, video.base64)
    }
  })

  registry.register({
    name: 'video.addaudio',
    description: 'Combina um vídeo e uma narração/áudio anexados, exportando um MP4 final.',
    agents: ['media', 'reasoning', 'synthesis'],
    timeoutMs: 150000,
    validate: (input): input is Record<string, unknown> =>
      object(input) && exactKeys(input, ['videoArtifactId', 'audioArtifactId']) &&
      typeof input.videoArtifactId === 'string' && ARTIFACT_ID.test(input.videoArtifactId) &&
      typeof input.audioArtifactId === 'string' && ARTIFACT_ID.test(input.audioArtifactId),
    execute: async (input, signal) => {
      const videoArtifact = workspace.getArtifact(workspaceId, input.videoArtifactId as string)
      const audioArtifact = workspace.getArtifact(workspaceId, input.audioArtifactId as string)
      if (!videoArtifact || !audioArtifact) throw new Error('Vídeo ou áudio anexado não encontrado nesta conversa.')
      const video = await addAudioToVideo(asFile(videoArtifact), asFile(audioArtifact), undefined, signal)
      return save(video.filename, video.mimeType, video.base64)
    }
  })

  registry.register({
    name: 'audio.edit',
    description: 'Edita áudio anexado: corte, redução de ruído, normalização, velocidade ou conversão.',
    agents: MEDIA_AGENTS,
    timeoutMs: 150000,
    validate: (input): input is Record<string, unknown> =>
      validArtifactRequest(input, ['edit']) && validateAudioEdit(input.edit),
    execute: async (input, signal) => {
      const artifact = workspace.getArtifact(workspaceId, input.artifactId as string)
      if (!artifact) throw new Error('Áudio anexado não encontrado nesta conversa.')
      const audio = await editAudio(asFile(artifact), input.edit, undefined, signal)
      return save(audio.filename, audio.mimeType, audio.base64)
    }
  })

  registry.register({
    name: 'media.analyze',
    description: 'Analisa imagem, vídeo ou áudio anexado usando Gemini.',
    agents: ['media', 'reasoning', 'research', 'synthesis'],
    timeoutMs: 180000,
    validate: (input): input is Record<string, unknown> =>
      validArtifactRequest(input, ['prompt']) && validateMediaPrompt(input.prompt),
    execute: async (input, signal) => {
      const artifact = workspace.getArtifact(workspaceId, input.artifactId as string)
      if (!artifact) throw new Error('Arquivo anexado não encontrado nesta conversa.')
      const kind = artifact.mimeType.startsWith('image/') ? 'image' :
        artifact.mimeType.startsWith('video/') ? 'video' :
          artifact.mimeType.startsWith('audio/') ? 'audio' :
            artifact.mimeType === 'application/pdf' ? 'document' : null
      if (!kind) throw new Error('A análise multimodal aceita imagem, vídeo ou áudio.')
      const result = await analyzeMedia(asFile(artifact), kind, input.prompt as string, signal)
      return { analysis: result.text.slice(0, 5500), model: result.model, artifactId: artifact.id }
    }
  })

  registry.register({
    name: 'documents.read.text',
    description: 'Lê arquivos TXT e Markdown anexados à conversa.',
    agents: ['media', 'reasoning', 'research', 'programming', 'synthesis'],
    timeoutMs: 5000,
    validate: (input): input is Record<string, unknown> => validArtifactRequest(input),
    execute: input => {
      const artifact = workspace.getArtifact(workspaceId, input.artifactId as string)
      if (!artifact) throw new Error('Documento anexado não encontrado nesta conversa.')
      if (!['text/plain', 'text/markdown'].includes(artifact.mimeType)) {
        throw new Error('Leitura direta disponível apenas para TXT e Markdown.')
      }
      const content = artifact.content.toString('utf8')
      if (content.length > 5500) throw new Error('O texto excede o limite de leitura de 5.500 caracteres.')
      return { filename: artifact.filename, content }
    }
  })
}
