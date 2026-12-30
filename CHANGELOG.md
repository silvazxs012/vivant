# Changelog

## Unreleased — Adaptive intelligence
- Added per-agent generation profiles with complexity-aware token budgets and reasoning effort.
- Added provider-specific generation parameter mapping and bounded provider-attempt timeouts.
- Added provider circuit breaker, health reporting, adaptive configuration API and a bounded in-memory cache for stable first-pass answers.
- Added a 0.65 planning-confidence threshold with deterministic fallback.
- Added regression tests for configuration, adapters, cache, provider health, planning confidence and API responses.


## 0.4.0 — Orquestração, memória e segurança operacional
- Orquestrador com plano de tarefas, dependências e execução paralela limitada.
- Seis agentes especializados, incluindo auditoria e síntese.
- Registro de ferramentas com validação, permissões, timeout e auditoria.
- Workspace e memória persistentes em SQLite, com busca FTS5 e relações.
- Gerenciamento de skills com validação de manifesto e permissões.
- Registro ativo de provedores limitado a Groq e OpenRouter.
- Servidor local por padrão, autenticação opcional por Bearer token e escrita de arquivos desativada por padrão.
- Contexto de execução específico para cada agente especialista.

## 0.1.0 — Fundação
- Estrutura inicial criada.
- Servidor Hono configurado.
- Rotas iniciais implementadas.
- Testes automatizados adicionados.
- Documentação inicial criada.
