export type TaskType =
  | 'programming'
  | 'research'
  | 'communication'
  | 'reasoning'

export function classifyTask(message: string): TaskType {
  const text = message.toLowerCase()

  if (
    /\b(código|codigo|programar|programação|programacao|software|bug|typescript|javascript|python|api|backend|frontend|desenvolver|aplicativo|app|site|debug|inspecione|inspecionar|inspecao|listar|liste|ler|leia|leitura|arquivo|arquivos|projeto|projetos|implementar|implemente|testar|teste|corrigir|corrija|revisar|revise)\b/.test(text)
  ) {
    return 'programming'
  }

  if (
    /\b(pesquise|pesquisar|pesquisa|investigue|investigar|fontes|atualidades|notícias|noticias|compare empresas|mercado|dados atuais)\b/.test(text)
  ) {
    return 'research'
  }

  if (
    /\b(escreva|escrever|redija|redigir|texto|roteiro|história|historia|email|e-mail|publicação|publicacao|comunique)\b/.test(text)
  ) {
    return 'communication'
  }

  return 'reasoning'
}

export function selectAgents(message: string): string[] {
  const type = classifyTask(message)

  const specialists: Record<TaskType, string> = {
    programming: 'programming',
    research: 'research',
    communication: 'communication',
    reasoning: 'reasoning'
  }

  return [
    specialists[type],
    'audit',
    'synthesis'
  ]
}
