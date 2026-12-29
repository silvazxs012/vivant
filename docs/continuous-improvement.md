# Aperfeiçoamento contínuo da VIVANT

A VIVANT pode melhorar continuamente por meio de avaliação de resultados, memória procedural, seleção de estratégias, descoberta de skills e experimentos controlados. Isso não equivale a treinar automaticamente os pesos de um modelo.

## Ciclo proposto

1. Registrar resultados de tarefas e feedback explícito.
2. Identificar erros recorrentes e oportunidades de melhoria.
3. Criar uma hipótese (prompt, estratégia, skill ou configuração).
4. Avaliar baseline e candidato no mesmo conjunto de tarefas.
5. Rejeitar candidatos com violações de segurança/privacidade, regressão de qualidade, custo excessivo ou latência excessiva.
6. Encaminhar candidatos aprovados para revisão humana.
7. Ativar somente após aprovação, com versão anterior disponível para rollback.

## Limites de segurança

- Skills e conteúdos externos são dados não confiáveis.
- Instalação não implica ativação ou execução de scripts.
- Alterações em código-fonte, credenciais, permissões, rede ou sistema operacional exigem aprovação explícita.
- Experimentos devem ter limites configuráveis de custo, duração, tentativas e paralelismo.
- Não permitir recursão infinita, execução irrestrita ou uso de credenciais para terceiros.
- Manter logs de decisões e resultados sem registrar segredos.

## Estado desta fundação

`src/improvement/evaluation.ts` implementa a política determinística que avalia se um candidato pode ser encaminhado para revisão. Ela não altera código, pesos de modelos, skills ativas ou configurações. A integração com armazenamento, painel de revisão e execução de experimentos será feita em etapas separadas.

## Registro e revisão de avaliações

A API protegida por `VIVANT_API_KEY` mantém o histórico no SQLite:

- `POST /api/improvements/evaluations`: compara métricas de baseline e candidato e registra a decisão.
- `GET /api/improvements`: lista o histórico; aceita os filtros `pending_review`, `approved`, `rejected` e `not_reviewable`.
- `POST /api/improvements/:id/review`: registra aprovação ou rejeição humana de uma avaliação elegível.

Uma aprovação registra somente a decisão de revisão. Ela **não ativa** modelos, skills, prompts ou código. A ativação e o rollback continuam sendo etapas separadas e exigem controles próprios.


## Telemetria de resultados reais

A rota protegida `GET /api/improvements/outcomes` apresenta metadados operacionais das execuções concluídas: tipo de tarefa, provedor, modelo, número de execuções e latência observada. O conteúdo dos prompts e das respostas não é copiado para essa tabela.

No chat, usuários com chave de gestão configurada podem registrar uma avaliação explícita binária (`1 = não ajudou`, `5 = ajudou`) por execução. Cada execução aceita somente uma avaliação. O resumo converte a média dessas avaliações para uma escala de 0 a 100 e informa separadamente quantas execuções receberam nota.

Limitações deliberadas:
- A latência é medida localmente no servidor; não é uma medição de qualidade.
- O custo por tarefa ainda não é estimado, pois os provedores atuais não fornecem uma base uniforme e confiável de custo por chamada.
- Segurança e privacidade não são presumidas como perfeitas por falta de incidentes registrados; precisam de avaliação própria.
- Avaliações positivas/negativas são sinais humanos simples, não substituem benchmarks controlados nem revisão especializada.
- Os dados não ativam modelos, prompts, skills ou código automaticamente.


## Comparação baseline/candidato na interface

O painel Aperfeiçoamento permite registrar manualmente métricas verificadas para um baseline e uma proposta: qualidade (0–100), violações de segurança, violações de privacidade, custo por tarefa (USD), latência média (ms) e número de tarefas avaliadas. O nome pode identificar uma comparação de modelo, provedor, prompt ou skill.

Não estime violações ou custos sem evidência. Quando um valor não puder ser medido, não invente zero: obtenha os dados antes de registrar a comparação. A política padrão exige pelo menos 20 tarefas avaliadas em cada lado e a mesma quantidade de tarefas no baseline e no candidato, para evitar comparações com amostras diferentes. Latência zero é tratada como medição inválida; um baseline gratuito não pode aprovar um candidato que introduza custo por tarefa. Candidatos elegíveis seguem para revisão humana. Aprovação registra somente a decisão; não ativa automaticamente alterações.


### Atribuição do feedback ao agente final

O feedback da resposta é associado ao agente que realmente produziu a resposta final (por exemplo, `synthesis` quando a síntese foi concluída). O tipo de intenção identificado pelo roteador permanece disponível separadamente como `intentType`. Isso evita que a avaliação do provedor da síntese seja usada como se fosse avaliação de outro especialista.
