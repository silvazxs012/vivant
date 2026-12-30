import { accessSync, constants } from 'node:fs'
import { delimiter, join } from 'node:path'

export type CapabilityStatus = 'available' | 'needs_configuration' | 'planned'
export type CapabilityCategory =
  | 'intelligence'
  | 'skills'
  | 'development'
  | 'image'
  | 'video'
  | 'documents'
  | 'audio'

export interface CapabilityDescriptor {
  id: string
  name: string
  category: CapabilityCategory
  description: string
  status: CapabilityStatus
  execution: 'native' | 'external_provider' | 'planned'
  requirements: string[]
}

function ffmpegAvailable(env: NodeJS.ProcessEnv): boolean {
  if (env.FFMPEG_PATH?.trim()) return true
  const searchPath = env.PATH?.split(delimiter).filter(Boolean) || []
  return searchPath.some(directory => {
    try {
      accessSync(join(directory, 'ffmpeg'), constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}

export function getCapabilityCatalog(
  env: NodeJS.ProcessEnv = process.env,
  textProviderReady = false
): CapabilityDescriptor[] {
  const imageReady = Boolean(env.OPENAI_API_KEY?.trim())
  const mediaReady = Boolean(env.GEMINI_API_KEY?.trim())
  const videoGenerationReady = Boolean(env.REPLICATE_API_TOKEN?.trim() && env.REPLICATE_VIDEO_MODEL?.trim())
  const ffmpegReady = ffmpegAvailable(env)
  const videoEditingReady = ffmpegReady
  const voiceReady = Boolean(env.OPENAI_API_KEY?.trim())
  const audioEditingReady = ffmpegReady

  return [
    {
      id: 'intelligence.chat',
      name: 'Conversa e raciocínio',
      category: 'intelligence',
      description: 'Conversa com provedores configurados e coordena agentes especializados.',
      status: textProviderReady ? 'available' : 'needs_configuration',
      execution: 'native',
      requirements: textProviderReady ? [] : ['Configure ao menos um provedor de texto.']
    },
    {
      id: 'skills.manage',
      name: 'Biblioteca de Skills',
      category: 'skills',
      description: 'Criar, pesquisar, instalar, revisar, habilitar, desabilitar e remover Skills documentais.',
      status: 'available',
      execution: 'native',
      requirements: []
    },
    {
      id: 'skills.discover',
      name: 'Find Skill',
      category: 'skills',
      description: 'Pesquisar Skills públicas e inspecionar Skills em repositórios privados selecionados no GitHub.',
      status: 'available',
      execution: 'external_provider',
      requirements: ['A pesquisa pública depende dos limites de taxa do GitHub.']
    },
    {
      id: 'development.assist',
      name: 'Programação e análise de projetos',
      category: 'development',
      description: 'Agentes de programação podem analisar código, executar verificações e usar ferramentas de projeto autorizadas com snapshots e reversão segura.',
      status: textProviderReady ? 'available' : 'needs_configuration',
      execution: 'native',
      requirements: textProviderReady ? [] : ['Configure um provedor de texto.']
    },
    {
      id: 'research.deep',
      name: 'Pesquisa profunda na web',
      category: 'intelligence',
      description: 'Executa até cinco pesquisas complementares, deduplica fontes e retorna evidências com URLs para auditoria.',
      status: env.TAVILY_API_KEY?.trim() ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: env.TAVILY_API_KEY?.trim() ? [] : ['Configure TAVILY_API_KEY.']
    },
    {
      id: 'image.generate',
      name: 'Geração de imagens',
      category: 'image',
      description: 'Gerar uma imagem a partir de uma descrição textual.',
      status: imageReady ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: imageReady ? [] : ['Configure OPENAI_API_KEY.']
    },
    {
      id: 'image.analyze',
      name: 'Análise de imagens',
      category: 'image',
      description: 'Enviar uma imagem para análise e perguntas visuais.',
      status: mediaReady ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: mediaReady ? [] : ['Configure GEMINI_API_KEY.']
    },
    {
      id: 'video.analyze',
      name: 'Análise de vídeos',
      category: 'video',
      description: 'Enviar um vídeo para análise multimodal por provedor externo.',
      status: mediaReady ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: mediaReady ? [] : ['Configure GEMINI_API_KEY.']
    },
    {
      id: 'image.edit',
      name: 'Edição de imagens',
      category: 'image',
      description: 'Enviar uma imagem existente e aplicar alterações por instrução textual.',
      status: imageReady ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: imageReady ? [] : ['Configure OPENAI_API_KEY.']
    },
    {
      id: 'video.generate',
      name: 'Geração de vídeos',
      category: 'video',
      description: 'Gerar vídeos a partir de uma descrição textual usando um provedor de vídeo.',
      status: videoGenerationReady ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: videoGenerationReady ? [] : ['Configure REPLICATE_API_TOKEN e REPLICATE_VIDEO_MODEL.']
    },
    {
      id: 'video.edit',
      name: 'Edição de vídeos',
      category: 'video',
      description: 'Cortar, converter, remover áudio e ajustar a velocidade de vídeos; combinar vídeo e narração pelo agente.',
      status: videoEditingReady ? 'available' : 'needs_configuration',
      execution: 'native',
      requirements: videoEditingReady ? [] : ['Instale FFmpeg e configure FFMPEG_PATH.']
    },
    {
      id: 'documents.create',
      name: 'Documentos, apresentações e planilhas',
      category: 'documents',
      description: 'Criar e exportar documentos PDF, DOCX, apresentações PPTX e planilhas XLSX.',
      status: 'available',
      execution: 'native',
      requirements: ['Criação de PDF, DOCX, PPTX e XLSX; edição e leitura de documentos existentes ainda não estão implementadas.']
    },
    {
      id: 'audio.analyze',
      name: 'Transcrição e análise de áudio',
      category: 'audio',
      description: 'Enviar áudio para transcrição, resumo e perguntas sobre o conteúdo.',
      status: mediaReady ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: mediaReady ? [] : ['Configure GEMINI_API_KEY.']
    },
    {
      id: 'audio.generate',
      name: 'Geração de voz',
      category: 'audio',
      description: 'Gerar narração e fala a partir de texto.',
      status: voiceReady ? 'available' : 'needs_configuration',
      execution: 'external_provider',
      requirements: voiceReady ? [] : ['Configure OPENAI_API_KEY para voz Realtime.']
    },
    {
      id: 'audio.edit',
      name: 'Edição de áudio',
      category: 'audio',
      description: 'Cortar, reduzir ruído, normalizar, ajustar velocidade e converter arquivos de áudio.',
      status: audioEditingReady ? 'available' : 'needs_configuration',
      execution: 'native',
      requirements: audioEditingReady ? [] : ['Instale FFmpeg e configure FFMPEG_PATH.']
    }
  ]
}
