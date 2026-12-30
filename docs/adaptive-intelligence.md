# Inteligência adaptativa

A VIVANT usa perfis de geração determinísticos por agente e ajusta o orçamento de saída conforme a complexidade do plano. O planejador semântico também precisa declarar confiança mínima de 0,65; abaixo disso, a VIVANT usa o plano determinístico validado.

## Perfis

- reasoning: temperatura baixa, orçamento moderado e esforço de raciocínio alto quando suportado.
- research: temperatura baixa e penalidades leves para reduzir repetição.
- programming: temperatura baixa, orçamento maior e esforço alto quando suportado.
- communication: temperatura maior para permitir variedade de linguagem.
- media: perfil equilibrado.
- audit: temperatura baixa e perfil conservador.
- synthesis: orçamento maior para consolidar entregáveis completos.

## Compatibilidade entre provedores

As opções são traduzidas por adaptador, não enviadas indiscriminadamente:

- APIs OpenAI-compatible: temperature, top_p, max_tokens, penalties, stop, seed e JSON mode.
- Gemini: generationConfig com temperature, topP, penalties, stopSequences, seed, responseMimeType e maxOutputTokens.
- ChatGPT Responses: max_output_tokens; reasoning.effort somente para famílias de modelos compatíveis; formato JSON quando solicitado. Parâmetros não suportados são omitidos.

A configuração de agente não garante que todos os provedores aceitem os mesmos valores. Erros de provedor continuam sujeitos ao fallback e ao circuit breaker.

## Limites

Variáveis opcionais:

- VIVANT_MAX_OUTPUT_TOKENS: teto global de saída; 0 mantém os orçamentos por agente.
- VIVANT_MAX_TOOL_CALLS: teto de chamadas de ferramenta por agente (1–12).
- VIVANT_AGENT_TIMEOUT_MS: timeout por tentativa de provedor (5–180 segundos).

Os valores são limitados no código para impedir configurações acidentais excessivas.

## Cache de geração

A VIVANT mantém um cache LRU somente em memória, com TTL curto e limite de entradas. O cache é opt-in por chamada e o agente só o habilita para tarefas simples e estáveis que não sejam pesquisa ou mídia. Apenas respostas diretas da primeira geração são armazenadas; solicitações de ferramenta e respostas após execução de ferramentas nunca são armazenadas. Chamadas de ferramenta, saídas incompletas e tarefas dinâmicas não são armazenadas. O cache é perdido ao reiniciar o processo.

## Saúde dos provedores

O circuit breaker abre após três falhas consecutivas e mantém o provedor em cooldown por 30 segundos. Provedores saudáveis são priorizados; se todos estiverem em cooldown, apenas o mais próximo de recuperação é testado.

O estado é mantido em memória e reinicia com o processo. A rota /api/models expõe somente o estado de saúde, sem credenciais. A rota /api/intelligence/config expõe os perfis calculados.

## Validação

Os perfis e os mapeamentos de parâmetros possuem testes automatizados. A CI executa testes, verificação TypeScript, build e auditoria de dependências.