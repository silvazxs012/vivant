export type TaskType =
  | 'programming'
  | 'research'
  | 'communication'
  | 'reasoning'
  | 'media'

export function classifyTask(message: string): TaskType {
  const text = message.toLowerCase()

  if (
    /\b(código|codigo|programar|programação|programacao|software|bug|typescript|javascript|python|api|backend|frontend|desenvolver|aplicativo|app|site|debug|inspecione|inspecionar|inspecao|projeto|projetos|implementar|implemente|testar|teste)\b/.test(text)
    || /(?:^|[\s/`])[-\w.]+\.(?:[cm]?[jt]sx?|py|rs|go|java|sql|php|css|html)(?=$|[\s,;`!?]|\.(?:\s|$))/.test(text)
  ) {
    return 'programming'
  }

  if (
    /\b(pesquise|pesquisar|pesquisa|investigue|investigar|fontes|atualidades|notícias|noticias|compare empresas|mercado|dados atuais)\b/.test(text)
  ) {
    return 'research'
  }

  if (
    /\b(vídeo|video|imagem|foto|documento|pdf|docx|word|pptx|powerpoint|planilha|xlsx|voz|narração|narracao|áudio|audio|mp3|wav|mídia|midia|anexo|anexado|anexada)\b/.test(text) ||
    /\b(crie|criar|gere|gerar|monte|montar)\s+(?:uma\s+)?apresenta(?:ção|cao)\b/.test(text)
  ) return 'media'

  if (
    /\b(produto digital|produto low ticket|low ticket|ebook|e-book|curso digital|guia digital|copy|landing page|página de vendas|página de venda|oferta|conteúdo|conteudo|crie um produto|criar um produto|monte um produto|desenvolva um produto|desenvolver um produto|estratégia de vendas|estrategia de vendas)\b/.test(text) ||
    /\b(escreva|escrever|redija|redigir|texto|roteiro|história|historia|email|e-mail|publicação|publicacao|comunique)\b/.test(text)
  ) {
    return 'communication'
  }

  // Generic actions only imply workspace access when no clearer intent matched.
  if (/\b(listar|liste|ler|leia|leitura|arquivo|arquivos|corrigir|corrija|revisar|revise)\b/.test(text)) return 'programming'

  return 'reasoning'
}

export function selectAgents(message: string): string[] {
  const type = classifyTask(message)

  const specialists: Record<TaskType, string> = {
    programming: 'programming',
    research: 'research',
    communication: 'communication',
    reasoning: 'reasoning',
    media: 'media'
  }

  return [
    specialists[type],
    'audit',
    'synthesis'
  ]
}
