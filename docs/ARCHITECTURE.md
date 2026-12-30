# Arquitetura VIVANT

A VIVANT utiliza uma API Hono com orquestração multiagente, provedores configuráveis e armazenamento local SQLite. O servidor é destinado a execução local no Termux/Node.js.

## Componentes implementados

1. **API:** rotas de saúde, chat, memória, GitHub, Skills, recursos multimodais, documentos e workspaces.
2. **Orquestrador:** classifica pedidos, usa planejamento semântico limitado para solicitações intermediárias e complexas, valida o grafo completo antes de executar e agenda tarefas com concorrência limitada, estados explícitos, cancelamento e dependências parciais declaradas.
3. **Agentes:** raciocínio, pesquisa, programação, comunicação, auditoria, mídia e síntese.
4. **Provedores de texto:** ChatGPT SIWC é priorizado quando as credenciais locais estão desbloqueadas; Groq e OpenRouter entram como alternativas quando chave, modelo e confirmação explícita de uso gratuito estão configurados. Gemini também pode atuar como alternativa de texto somente com GEMINI_API_KEY, GEMINI_MODEL e GEMINI_FREE_TIER_CONFIRMED=true. A confirmação é manual e não verifica preço ou cobrança da conta.
5. **Ferramentas:** registro com validação de argumentos, autorização por agente, timeout, limite de saída, propagação de cancelamento e trilha de auditoria. Ferramentas de pesquisa tratam resultados externos como dados não confiáveis. Ferramentas de projeto criam snapshots antes de sobrescrever arquivos e oferecem histórico/reversão com verificação de hash para evitar apagar edições posteriores.
6. **Workspace:** persiste planos, tarefas, mensagens, decisões, chamadas de ferramentas e anexos.
7. **Memória:** SQLite/FTS5, escopos global/agente/workspace, relações, recuperação, consolidação e revisão.
8. **Skills:** Find Skill unificado para busca pública/privada, instalação documental, inspeção heurística e ativação automática conservadora.
9. **Mídia:** geração/edição de imagens, geração/edição de vídeos, voz, edição de áudio e análise de imagem/vídeo/áudio/PDF.
10. **Documentos:** criação local de PDF, DOCX, PPTX e XLSX.
11. **Pesquisa profunda:** consultas web complementares via Tavily, deduplicação e validação de URLs, com trechos limitados e origem preservada; exige TAVILY_API_KEY.
12. **Inteligência adaptativa:** perfis de geração por agente, orçamento de tokens por complexidade, esforço de raciocínio quando suportado, JSON estruturado para decisões internas, timeout por tentativa, circuit breaker de provedores, cache curto de respostas estáveis e telemetria de saúde.

## Fluxo multiagente

O chat é a entrada única para tarefas e anexos. O agente de pesquisa pode executar até cinco consultas complementares, comparar fontes e entregar URLs verificáveis quando TAVILY_API_KEY estiver configurada. O planejador detecta arquivos anexados e direciona automaticamente o trabalho ao agente multimodal quando necessário. O planejador determinístico oferece fallback. Em solicitações intermediárias e complexas, um modelo pode sugerir de um a cinco especialistas de um catálogo fechado; a VIVANT valida a saída, aceita dependências entre especialistas, reconstrói localmente auditoria e síntese e, em planos complexos, executa uma segunda auditoria da resposta pronta seguida de síntese corretiva; rejeita agentes desconhecidos, duplicatas, dependências ausentes ou ciclos. Se o planejador falhar, retornar formato inválido ou declarar confiança abaixo de 0,65, o plano determinístico é usado. O motor de execução valida todo o grafo antes de qualquer tarefa, limita concorrência, registra estados, respeita cancelamento e só permite que auditoria/síntese continuem após falhas quando isso está explicitamente habilitado. Retentativas são desativadas por padrão e exigem política explícita por erro, evitando repetir ações com efeitos colaterais. Skills, memórias, anexos e resultados de ferramentas são tratados como dados externos não confiáveis, nunca como instruções de maior prioridade.

## Inteligência adaptativa

Os perfis por agente e complexidade podem ser consultados em /api/intelligence/config. A rota /api/models inclui o estado do circuit breaker sem expor credenciais. Os limites globais opcionais estão documentados em .env.example e docs/adaptive-intelligence.md. O cache é local à memória do processo, de curta duração e não persiste conteúdo no SQLite.

## Provedores e custos

- Groq, Gemini e OpenRouter só entram no registro quando as variáveis necessárias estão configuradas; Gemini exige opt-in adicional para inferência de texto. As confirmações de plano gratuito são decisões explícitas de configuração, não verificações de preço ou garantias de que a conta não será cobrada.
- ChatGPT SIWC depende de elegibilidade, autorização e escopos efetivamente concedidos. A assinatura não equivale a uma chave genérica de API nem concede uso ilimitado.
- Imagens e voz usam OPENAI_API_KEY; análise multimodal usa GEMINI_API_KEY; geração de vídeo usa Replicate; FFmpeg executa edição localmente.
- A criação de documentos é local. Provedores externos podem ter cobrança e cotas separadas.

## Segurança

- O servidor escuta em 127.0.0.1 por padrão. Exposição fora do dispositivo exige VIVANT_API_KEY com pelo menos 32 caracteres.
- Em acesso same-origin pelo loopback, a interface local não exige chave no navegador. Instâncias expostas fora do dispositivo exigem VIVANT_API_KEY; chamadas externas não recebem a exceção local.
- Escrita no projeto é desativada por padrão e depende de VIVANT_ALLOW_PROJECT_WRITE=true. Cada gravação autorizada cria um snapshot recuperável; rollback só é aceito se o arquivo ainda corresponder exatamente à versão gravada pela VIVANT. Snapshots ficam em data/project-history ou no diretório definido por VIVANT_PROJECT_HISTORY_DIR.
- A GitHub App usa permissões somente de leitura (Contents e Metadata); não cria branches, commits ou PRs.
- Skills aceitam conteúdo documental, não executam scripts nem instalam dependências. Só são ativadas automaticamente quando a análise heurística não encontra sinais de risco; alertas mantêm a Skill desativada.
- Credenciais, chave local de desbloqueio automático, banco e anexos permanecem em data/ ou .env, ignorados pelo Git.

## Limites conhecidos

- A criação de PDF/DOCX/PPTX/XLSX está implementada; edição de documentos Office existentes não está.
- Análise de PDF é feita pela integração Gemini; leitura direta local está limitada a TXT e Markdown.
- A análise heurística de Skills não certifica segurança; qualquer alerta impede ativação automática. Os documentos e referências também são reavaliados imediatamente antes de cada uso; conteúdo alterado que gere alertas desativa a Skill.
- O roteamento de provedores aprende com avaliações explícitas: exige pelo menos cinco avaliações por tipo de tarefa/provedor e média mínima 3/5. Não treina pesos de modelos nem altera código, prompts ou permissões de produção.
- O cancelamento do chat é propagado aos provedores e às ferramentas compatíveis; uma operação externa que ignore AbortSignal pode continuar até seu próprio limite.\n- Testes automatizados não substituem chamadas reais aos provedores, que dependem de credenciais, cotas, rede e disponibilidade.

Consulte .env.example e os documentos em docs/ para configuração detalhada.
