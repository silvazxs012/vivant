# Histórico de conversas

A VIVANT expõe o histórico dos workspaces persistidos no SQLite:

- `GET /api/workspaces?limit=50` lista metadados sem retornar o conteúdo das mensagens.
- `GET /api/workspaces/:id` retorna mensagens, tarefas, decisões e chamadas de ferramentas de uma conversa.

As rotas exigem `VIVANT_API_KEY`, pois podem retornar conteúdo privado. A interface permite abrir conversas anteriores em modo de consulta; enviar uma nova mensagem cria uma nova execução/workspace. O histórico não é apagado ao clicar em “Nova conversa”.


## Continuidade de conversa

O chat pode continuar no mesmo workspace enviando `workspaceId` junto à nova mensagem. O orquestrador recupera até dez mensagens anteriores do usuário e dos agentes, limita o contexto e marca o histórico como conteúdo não confiável. “Nova conversa” limpa o ID local e inicia outro workspace. Ao reabrir uma conversa pelo histórico, a próxima mensagem continua naquele workspace.


O feedback de qualidade é vinculado a um identificador exclusivo por resposta, mesmo quando várias respostas pertencem ao mesmo workspace.
