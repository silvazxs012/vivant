# PROGRESSO.md — VIVANT

Atualizado em: 2026-12-30
Branch de trabalho: `feature/vivant-quality-9plus`
Base: `ecfbdda0aaaf9523b05c8b1de024d9acfc5afd22`

## Objetivo

Elevar a qualidade da VIVANT com evidências reproduzíveis. Meta do projeto: cada dimensão avaliada deve atingir pelo menos 9/10 em benchmarks definidos antes de ser considerada aprovada. Não existe garantia antecipada de que a meta será atingida; resultados reais serão registrados.

## Diagnóstico inicial confirmado

- Aplicação Node.js/TypeScript com Hono, interface web, SQLite e orquestração multiagente.
- Sete agentes: reasoning, research, programming, communication, media, audit e synthesis.
- Provedores existentes no código: ChatGPT SIWC, Groq, Gemini, OpenRouter e Muse Puter.
- O adaptador ChatGPT já usa a Responses API e trata parâmetros específicos de famílias de modelos.
- O registro atual não possui um provedor OpenAI API independente, apesar de OPENAI_API_KEY já ser usada por recursos multimodais.
- A documentação descreve Skills como pacotes documentais: instruções e referências Markdown são carregadas; scripts e dependências externas não são executados.
- A ativação de Skills é conservadora e reavalia documentos antes do uso.
- Há benchmarks automatizados básicos, mas somente nove casos CORE_BENCHMARKS, com pontuação baseada principalmente em presença/ausência de expressões. Isso não comprova qualidade semântica de 9/10.
- Existe avaliação de melhorias e feedback humano, mas isso não substitui um benchmark amplo, cego, repetível e com critérios por dimensão.
- A arquitetura já tem memória, pesquisa, auditoria, síntese, fallback, circuit breaker e limites de ferramentas.

## Plano por etapas

### Etapa 1 — Base de avaliação e documentação (em andamento)
- Definir dimensões, critérios e limites de aprovação.
- Separar testes determinísticos de avaliação semântica humana/modelo.
- Registrar baseline sem inventar pontuações.
- [x] Documentar protocolo semântico, sete dimensões, rubrica 0–10 e critérios mínimos de aprovação em `docs/benchmark-evaluation.md`.
- [x] Marcar no tipo de resultado que a pontuação legada é apenas checklist determinístico e exige revisão semântica (`scoreType` e `semanticReviewRequired`).
- [x] Construir 140 prompts semânticos congelados: 20 em cada uma das sete dimensões, com 5 casos adversariais por dimensão (`src/improvement/quality-benchmark.ts`).
- [x] Criar executor que preserva respostas brutas, falhas, truncamentos, duração e cancelamento; não atribui nota automática (`src/improvement/quality-runner.ts`).
- [x] Adicionar testes do executor para 140 casos, falhas, truncamentos, cancelamento e validação.
- [x] Criar comando local `npm run benchmark:quality` que salva evidências brutas em `reports/` sem inventar nota; documentar opt-ins e custo.
- [x] Implementar certificação semântica: dois revisores humanos distintos por caso, cinco critérios de 0–2, justificativa/evidência obrigatórias, média >=9 e zero falhas críticas.
- [x] Vincular cada revisão a um único ID de execução e ao SHA-256 da resposta bruta; CLI rejeita mistura de execuções, hashes divergentes e respostas incompletas.
- [x] Criar `npm run benchmark:certify` para validar revisões humanas e gerar relatório de certificação sem nota automática.
- [x] Adicionar testes estruturais para cobertura, unicidade, distribuição adversarial e imutabilidade (`tests/quality-benchmark.test.ts`).
- [x] CI no GitHub Actions aprovado no commit `86936c5068cd679a71c511ee6b7247d7e8933e0b`: 483 testes passaram, 0 falharam; `npm run check`, `npm run build`, sintaxe JS e auditoria de dependências passaram.
- [ ] Executar baseline semântico com provedor real e registrar respostas/evidências; depende de credenciais configuradas e pode gerar custo.
- [ ] Aplicar revisões independentes reais aos 140 resultados e registrar as sete certificações.
- [x] Adicionar testes automatizados para a classificação/relatório de Skills e validar via CI `npm test`, `npm run check` e `npm run build`.
- [ ] Repetir localmente no Termux após o pull; a validação executada nesta etapa foi no GitHub Actions, não no dispositivo.
- Manter este arquivo atualizado em cada etapa.

### Etapa 2 — OpenAI como provedor de modelos
- Implementar integração oficial e independente usando Responses API.
- Configuração explícita, opt-in, sem confundir assinatura ChatGPT Pro com faturamento da API.
- Validar modelos, parâmetros, erros, timeout, cancelamento e fallback com testes simulados.
- Teste real somente se o usuário configurar uma chave API e autorizar chamadas que podem gerar cobrança.

### Etapa 3 — Codex como agente especializado de programação
- Tratar Codex CLI como ferramenta/agente local de engenharia, não como provedor genérico de chat.
- Verificar instalação, versão, autenticação e suporte real no ambiente.
- Usar apenas diretório de trabalho permitido, aprovação explícita para escritas e comandos, limites de tempo e logs.
- Não expor tokens, não executar tarefas não confiáveis e não presumir que a assinatura Pro autoriza automação irrestrita.
- Se Termux/Android não for suportado, documentar alternativa segura sem simular integração.

### Etapa 4 — Precisão, instruções e transparência
- Melhorar extração de requisitos, concisão adaptativa e retenção de restrições.
- Reforçar separação entre fatos, hipóteses e dados não verificados.
- Exigir evidência para afirmações sobre ferramentas, pesquisa, arquivos e testes.
- Criar testes de regressão baseados nos erros observados.

### Etapa 5 — Skills realmente utilizadas
- Verificar injeção de instruções e seleção contextual por agente.
- Exibir quais Skills foram carregadas/usadas em cada execução.
- Garantir que status ativada/desativada corresponda ao comportamento efetivo.
- Manter execução de scripts e permissões perigosas bloqueadas por padrão.

### Etapa 6 — Colaboração e execução multiagente
- Avaliar atribuição de tarefas, contexto compartilhado, auditoria e síntese.
- Detectar redundância, contribuições vazias, falhas silenciosas e conclusões sem evidência.
- Melhorar recuperação e validação de resultados de ferramentas.

### Etapa 7 — Benchmarks e melhoria iterativa
- Criar conjunto representativo de pelo menos 20 tarefas por dimensão, com rubricas explícitas e casos adversariais.
- Comparar baseline e candidato nas mesmas tarefas.
- Pontuar cada dimensão de 0 a 10 com evidências e revisão independente.
- Corrigir e repetir até cada dimensão alcançar >=9; se não alcançar, registrar bloqueio e não declarar sucesso.
- Medir custo e latência quando houver dados confiáveis; não inventar métricas.

## Regras de segurança e custo

- Nenhuma chave ou token deve ser commitado.
- Chamadas reais à API podem gerar cobrança e exigem configuração explícita.
- ChatGPT Pro/Codex incluído no plano não equivale a crédito genérico da OpenAI API.
- Nenhuma Skill pode conceder permissões além das ferramentas autorizadas.
- Nenhuma ferramenta deve executar ações destrutivas ou externas sem autorização específica.
- Manter backup Git e alterações pequenas, revisáveis e reversíveis.

## Como testar

Na cópia local atualizada:
```bash
npm install
npm test
npm run check
npm run build
```

Para validar uma integração real de provedor, configurar somente as variáveis documentadas, executar teste de conectividade controlado e verificar o resultado retornado. Testes mockados não contam como teste real de serviço.

## Estado atual

- Diagnóstico inicial: concluído com leitura do código e documentação principal.
- Protocolo de avaliação semântica: documentado; dataset de 140 prompts, executor com parada segura e gate de certificação por dois revisores humanos criados; execução semântica e baseline ainda pendentes.
- OpenAI Responses API independente: implementação e testes mockados adicionados; CI aprovado; nenhuma chamada real feita e nenhuma cobrança gerada.
- Skills: rastreamento corrigido para reportar somente Skills aprovadas pela auditoria no mesmo passe em que suas instruções são injetadas; CI aprovado.
- Revisões semânticas: agora ficam vinculadas a uma execução única e ao hash SHA-256 da resposta, reduzindo risco de mistura/alteração das evidências.
- Pontuação do benchmark: explicitamente identificada como checklist determinístico, não como nota de qualidade.
- Plano: registrado.
- Implementações de provedor OpenAI e Codex: pendentes.
- Benchmarks de 9/10: dataset agora tem 140 prompts, mas ainda não houve execução semântica nem revisão independente; não há pontuação geral confiável.
- CI: workflow validou a branch; 483/483 testes, TypeScript, build, sintaxe JS e auditoria de dependências aprovados no commit `86936c5068cd679a71c511ee6b7247d7e8933e0b`. PR #41 continua em rascunho.
- Nenhuma dimensão está certificada como >=9/10.


## Development skills — feature/development-skills

Ten VIVANT-specific documentary skills added under `.skills/`, with upstream links and blob identifiers from Superpowers and Wshobson Agents. AGENTS.md defines consultation and evidence protocol. Local adaptations, not complete upstream packages; no scripts, dependencies or runtime activation. Application code unchanged. Effectiveness and CI not yet measured. No merge performed.

## Complementary development skills

Added 12 local documentary adaptations, bringing the library to 22 skills. Sources and upstream blob identifiers are recorded in each file. AGENTS.md updated. No application code, dependencies, workflows or runtime activation changed. Effectiveness and CI remain unmeasured; no merge performed.

## Focused programming and AI engineering skills

Added nine documentary adaptations/extensions, total 31. Consolidated integration and contract testing; existing architecture, review, performance, evaluation, feedback and tracing guidance covers remaining overlapping requests. No framework migration, dependencies, application code or runtime activation. Effectiveness not yet measured. Selective consultation and regression rejection policy added to AGENTS.md. No merge performed.

## Laboratório de engenharia — 30/12/2026

- Orientações consultadas: async-programming, automated-testing, code-review, security-audit e adaptive-model-routing.
- DAG: cancelamento síncrono interrompe novos disparos. Uma exceção síncrona ao comunicar conclusão é propagada sem repetir o trabalho. Tarefas já iniciadas ainda dependem de cancelamento cooperativo.
- Roteamento: intenção explícita de pesquisa, documento ou escrita precede verbos genéricos. Referências a código mantêm prioridade.
- Node 24 local com imports .ts: reproduzidas duas falhas de execução e quatro de classificação antes das correções. Após ajustes, 13 testes do executor e 8 de seleção passaram. CI de bb089ed aprovado. Conferir CI e laboratório da revisão final no GitHub Actions.
- Pendentes: comparação com modelo individual, custos, latência, 140 casos reais e revisão humana independente. Nenhuma chamada paga iniciada.

## Comparação controlada e contexto da equipe — 30/12/2026

Consultados llm-evaluation, agent-communication, automated-testing, code-review e security-audit. A versão 93e776d passou em 495 testes e no laboratório. CI c7d087b passou com testes do grafo real e inferência simulada. O teste local de contexto com 50 mil caracteres falhou antes e passou após a redistribuição. Conferir CI final e laboratório na revisão correspondente.

- Compartilhamento reserva espaço para contribuições tardias. A lista de agentes reflete tarefas com saída. Cache de geração desativado nas conversas persistentes, chamadas com memória e comparativo.
- scripts/compare-team.ts usa os 140 casos primeiro com o primeiro provedor e depois com o orquestrador. Apenas mensagens internas de equipe ficam disponíveis como ferramentas. Sem memória de conversa, acesso a projetos ou instalação automática de Skills nesse modo. A configuração local de roteamento ainda pode influenciar a ordem dos provedores.
- Execução manual somente após autorizar custos. Usar npx --no-install tsx scripts/compare-team.ts com VIVANT_COMPARE_CONFIRMED=true, VIVANT_COMPARE_PROVIDERS contendo nomes separados por vírgula e VIVANT_COMPARE_MAX_CALLS inteiro maior que 140. O teto conta invocações de generate, não requisições internas, tokens ou reais. Se insuficiente, o resultado será parcial. A referência precisa concluir antes de iniciar a equipe.
- reports/ contém respostas privadas, tempos, tentativas e agentes por caso. Não publicar. Ainda falta executar com provedores reais, verificar cobertura por modelo, comparar custos e obter duas avaliações humanas independentes por resposta. O comparativo textual não testa ferramentas externas, multimodalidade ou Codex. Sem nota certificada.
