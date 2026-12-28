# Gestão de memória

A API de gestão permite consultar, corrigir, arquivar, excluir e revisar memórias globais.

## Autenticação obrigatória

Defina `VIVANT_API_KEY` com pelo menos 32 caracteres no ambiente do servidor. Todas as rotas `/api/memories` exigem:

```http
Authorization: Bearer SUA_CHAVE
```

Se a chave não estiver configurada ou tiver menos de 32 caracteres, a gestão responde HTTP 503. Chave ausente ou incorreta responde HTTP 401. Não coloque a chave no frontend, em repositório ou em logs.

## Rotas

| Método | Rota | Função |
|---|---|---|
| GET | `/api/memories` | Lista memórias globais ativas; aceita `q` e `limit` |
| GET | `/api/memories/:id` | Consulta uma memória e suas relações |
| PATCH | `/api/memories/:id` | Atualiza `title`, `content`, `kind`, `confidence` ou `tags` |
| POST | `/api/memories/:id/archive` | Arquiva sem apagar |
| DELETE | `/api/memories/:id` | Exclui permanentemente |
| GET | `/api/memories/reviews` | Lista revisões; aceita `status` e `limit` |
| POST | `/api/memories/reviews/:id/resolve` | Aceita ou rejeita uma revisão |

Para resolver uma revisão, envie JSON `{"action":"accept"}` ou `{"action":"reject"}`.

## Regras automáticas

- Conversas comuns não são armazenadas automaticamente.
- Declarações explícitas e duradouras podem criar uma memória.
- Uma mudança só substitui automaticamente uma memória quando a mensagem contém um marcador explícito de correção/atualização e existe exatamente uma memória relacionada.
- Possíveis contradições ou correspondências ambíguas entram na fila de revisão. A memória anterior permanece intacta até a decisão.
- A resolução da fila é transacional e uma revisão não pode ser aplicada duas vezes.
- O índice FTS5 é atualizado na mesma transação que altera a memória.

Marcadores de atualização reconhecidos incluem “na verdade”, “corrigindo”, “atualize”, “mudei de ideia”, “isso mudou” e “agora”, seguidos por uma declaração explícita que o extrator reconheça.

## Exemplo

```bash
curl -H "Authorization: Bearer $VIVANT_API_KEY" \
  "http://127.0.0.1:8788/api/memories"

curl -X POST \
  -H "Authorization: Bearer $VIVANT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"action":"accept"}' \
  "http://127.0.0.1:8788/api/memories/reviews/ID_DA_REVISAO/resolve"
```

A API atualmente administra memórias de escopo global. Memórias de agentes e workspaces não são expostas por estas rotas.
