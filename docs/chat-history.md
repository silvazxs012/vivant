# Histórico de conversas

A VIVANT expõe o histórico dos workspaces persistidos no SQLite:

- `GET /api/workspaces?limit=50` lista metadados sem retornar o conteúdo das mensagens.
- `GET /api/workspaces/:id` retorna mensagens, tarefas, decisões e chamadas de ferramentas de uma conversa.

As rotas exigem `VIVANT_API_KEY`, pois podem retornar conteúdo privado. A interface permite abrir conversas anteriores em modo de consulta; enviar uma nova mensagem cria uma nova execução/workspace. O histórico não é apagado ao clicar em “Nova conversa”.
