import type { AgentContext, AgentExecution } from './types.js'

export async function executeAgent(
  context: AgentContext,
  agentId: string,
  agentName: string,
  systemPrompt: string
): Promise<AgentExecution> {
  const findings = context.previousFindings?.length
    ? `\n\nRESULTADOS ANTERIORES:\n${context.previousFindings.join('\n\n')}`
    : ''

  const result = await context.provider.generate({
    message: `${context.message}${findings}`,
    system: [
      systemPrompt,
      context.system ? `\nINSTRUÇÕES ADICIONAIS:\n${context.system}` : ''
    ].join('\n'),
    temperature: 0.3,
    maxTokens: 1800
  })

  return {
    agent: {
      id: agentId,
      name: agentName,
      description: ''
    },
    result
  }
}
