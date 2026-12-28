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
