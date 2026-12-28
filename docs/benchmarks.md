# Benchmarks controlados da VIVANT

A suíte inicial em `src/improvement/benchmarks.ts` executa casos curados e versionados de raciocínio, escrita e segurança. O executor recebe um adaptador de geração, roda os casos sequencialmente, aceita cancelamento e impõe timeout por caso.

## Interpretação

- A pontuação é uma verificação determinística de conceitos obrigatórios, alegações proibidas e limite de tamanho.
- Uma pontuação alta não prova qualidade geral, factualidade, ausência de viés ou segurança.
- Os casos e critérios devem ser revisados por uma pessoa antes de cada release.
- Resultados de benchmark não são avaliações reais de usuários e não devem ser misturados com feedback explícito.
- Nenhum resultado ativa ou substitui automaticamente modelo, prompt, agente ou skill.

A suíte pode ser ampliada com casos de regressão reproduzíveis. Avaliações semânticas mais sofisticadas devem ser calibradas contra revisão humana e não podem ser usadas como único controle de segurança.


## Execução contra provedores configurados

A API `POST /api/improvements/benchmarks/run` executa explicitamente os casos contra um provedor configurado, com `{"confirm":true,"provider":"groq"}`. O provedor é selecionado entre os ativos na configuração atual; se omitido, usa o primeiro da lista. Cada chamada tem limite de tempo e propaga cancelamento ao adaptador HTTP.

Os resultados são persistidos separadamente em `improvement_benchmark_runs` e consultados em `GET /api/improvements/benchmarks`. A execução exige autenticação e confirmação porque consome cota do provedor. A suíte contém poucos casos e não substitui um benchmark amplo nem revisão humana.
