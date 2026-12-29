import { classifyTask } from './router.js'

export type Complexity = 'simple' | 'intermediate' | 'complex'

export interface PlannedTask {
  key: string
  agentId: string
  description: string
  dependsOn: string[]
}

export interface ExecutionPlan {
  complexity: Complexity
  taskType: string
  reasoning: string
  tasks: PlannedTask[]
}

export function assessComplexity(message: string): Complexity {
  const text = message.toLowerCase()
  const words = text.trim().split(/\s+/).length

  const complexSignals =
    /\b(completo|complexo|arquitetura|estratégia|estrategia|detalhado|detalhada|múltiplas|multiplas|integrado|integração|integracao|sistema inteiro|do zero|ponta a ponta)\b/g

  const intermediateSignals =
    /\b(compare|comparar|analise|análise|planeje|planejamento|explique|explique melhor|etapas|vantagens|desvantagens|alternativas|passo a passo)\b/g

  const complexCount = [...text.matchAll(complexSignals)].length
  const intermediateCount = [...text.matchAll(intermediateSignals)].length
  const multipleRequests = (text.match(/\b(e também|além disso|alem disso|depois|também|tambem)\b/g) || []).length

  if (
    words > 180 ||
    complexCount >= 2 ||
    (complexCount >= 1 && multipleRequests >= 1)
  ) {
    return 'complex'
  }

  if (
    words > 45 ||
    complexCount >= 1 ||
    intermediateCount >= 1 ||
    multipleRequests >= 2
  ) {
    return 'intermediate'
  }

  return 'simple'
}

export function buildExecutionPlan(message: string): ExecutionPlan {
  const complexity = assessComplexity(message)
  const taskType = classifyTask(message)

  const specialists = new Set<string>([taskType])

  const text = message.toLowerCase()

  const needsResearch =
    /\b(pesquise|pesquisa|fontes|referências|referencias|atual|atualmente|mercado|dados|evidências|evidencias|compare|potencial comercial|público-alvo|publico-alvo|concorrência|concorrencia|demanda|validação de mercado|validacao de mercado|produto digital|low ticket)\b/.test(text)

  const hasAttachedArtifacts = /\bARQUIVOS ANEXADOS DISPONÍVEIS\b/i.test(message)
  const mediaCreationSignals =
    /\b(logo|logotipo|ilustração|ilustracao|ilustre|desenho|desenhe|desenhar|arte|capa|thumbnail|miniatura|infográfico|infografico|pôster|poster|cartaz|banner|avatar|ícone|icone)\b/.test(text)
  const needsMedia = hasAttachedArtifacts || mediaCreationSignals ||
    /\b(vídeo|video|imagem|foto|documento|pdf|docx|word|pptx|powerpoint|planilha|xlsx|voz|narração|narracao|áudio|audio|mp3|wav|mídia|midia|anexo|anexado|anexada|transcreva|transcrever|narre|narrar)\b/.test(text) ||
    /\b(crie|criar|gere|gerar|monte|montar)\s+(?:uma\s+)?apresenta(?:ção|cao)\b/.test(text)
  if (needsMedia) specialists.add('media')

  const needsContentCreation = /\b(produto digital|produto low ticket|low ticket|ebook|e-book|curso digital|guia digital|copy|landing page|página de vendas|página de venda|oferta|crie um produto|criar um produto|monte um produto|desenvolva um produto|desenvolver um produto|estratégia de vendas|estrategia de vendas)\b/.test(text)
  if (needsContentCreation) specialists.add('communication')

  const needsProgramming =
    /\b(código|codigo|programar|programação|programacao|software|bug|typescript|javascript|python|api|backend|frontend|desenvolver|aplicativo|app|site|sistema|inspecione|inspecionar|inspecao|listar|liste|ler|leia|leitura|arquivo|arquivos|projeto|projetos|implementar|implemente|testar|teste|corrigir|corrija|revisar|revise)\b/.test(text)

  if (complexity === 'complex') {
    specialists.add('reasoning')
  }

  if (needsResearch && complexity !== 'simple') {
    specialists.add('research')
  }

  if (needsProgramming && complexity !== 'simple') {
    specialists.add('programming')
  }

  const specialistTasks: PlannedTask[] = [...specialists].map(
    (agentId, index) => ({
      key: `specialist-${index + 1}`,
      agentId,
      description: ({
        reasoning: 'Definir objetivos, requisitos, restrições, decisões e riscos da solução.',
        research: 'Pesquisar evidências e fontes relevantes; separar fatos confirmados de lacunas.',
        programming: 'Inspecionar ou projetar a implementação técnica, arquivos, código e testes necessários.',
        communication: 'Criar o conteúdo final solicitado, não apenas um plano. Entregar material utilizável, completo e organizado, adequado ao público e ao objetivo comercial.',
        media: 'Criar, editar ou analisar arquivos multimodais solicitados usando ferramentas reais e registrar os artefatos gerados.',
      } as Record<string, string>)[agentId] || `Executar análise especializada: ${agentId}.`,
      dependsOn: []
    })
  )

  const tasks: PlannedTask[] = [...specialistTasks]

  // Multi-domain intermediate plans also benefit from an independent review.
  // Keep small plans lean to avoid unnecessary latency and provider cost.
  const shouldAudit = complexity === 'complex' ||
    (complexity === 'intermediate' && specialistTasks.length >= 3)

  if (shouldAudit) {
    tasks.push({
      key: 'audit',
      agentId: 'audit',
      description: 'Revisar resultados, evidências, contradições e riscos.',
      dependsOn: specialistTasks.map(task => task.key)
    })
  }

  const shouldSynthesize =
    complexity === 'complex' || specialistTasks.length > 1

  if (shouldSynthesize) {
    const synthesisDependencies = tasks.map(task => task.key)

    tasks.push({
      key: 'synthesis',
      agentId: 'synthesis',
      description: 'Consolidar resultados em uma resposta final.',
      dependsOn: synthesisDependencies
    })
  }

  if (complexity === 'complex' && shouldSynthesize) {
    tasks.push({
      key: 'final-review',
      agentId: 'audit',
      description: 'Revisar a resposta já sintetizada contra cada requisito original; apontar omissões, contradições, riscos e afirmações sem suporte.',
      dependsOn: ['synthesis']
    })
    tasks.push({
      key: 'final-answer',
      agentId: 'synthesis',
      description: 'Produzir a resposta definitiva corrigindo os pontos da auditoria final e preservando todos os requisitos do usuário.',
      dependsOn: ['final-review']
    })
  }

  return {
    complexity,
    taskType,
    reasoning: complexity === 'complex'
      ? `Plano complexo: ${specialistTasks.length} especialista(s), auditoria independente, síntese e revisão final da resposta.`
      : shouldSynthesize
        ? `Plano intermediário: ${specialistTasks.length} especialistas trabalhando em paralelo e síntese dos resultados.`
        : `Plano ${complexity}: resposta direta de ${taskType}, sem etapas adicionais desnecessárias.`,
    tasks
  }
}
