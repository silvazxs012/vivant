# VIVANT — Estado do projeto

Versão do pacote/API: 0.4.0
Ambiente-alvo: Termux / Node.js / TypeScript
Servidor: Hono
Porta padrão: 8788

## Objetivo
Construir uma IA multiagente com orquestração, agentes especializados, provedores configuráveis, memória persistente, colaboração e ferramentas controladas.

## Implementado no repositório
- API Hono com rotas de saúde, modelos, agentes e chat.
- Orquestrador com plano de execução, dependências e concorrência limitada.
- Seis agentes: raciocínio, pesquisa, programação, comunicação, auditoria e síntese.
- Registro de ferramentas com permissões por agente, validação, timeout e auditoria.
- Ferramentas de projeto para listar e ler arquivos; escrita exige habilitação explícita.
- Memória SQLite com busca FTS5, escopos, relações, recuperação e projeção Markdown.
- Workspace SQLite para planos, mensagens, tarefas, decisões e chamadas de ferramentas.
- Skills instaláveis com validação de manifesto e permissões restritas.
- Adaptadores adicionais existem no código; o registro ativo de provedores autoriza somente Groq e OpenRouter.

## Segurança operacional
- O servidor escuta em 127.0.0.1 por padrão.
- Para escutar em endereço não local, configure VIVANT_API_KEY com pelo menos 32 caracteres.
- Quando VIVANT_API_KEY está configurada, POST /api/chat exige Authorization: Bearer.
- project.write fica desativado por padrão; habilite apenas em ambiente controlado com VIVANT_ALLOW_PROJECT_WRITE=true.
- Nunca versione .env, bancos locais, credenciais ou tokens.

## Verificações
Execute npm test, npm run check e npm run build no ambiente local após atualizar o repositório. Testes automatizados não substituem testes reais dos provedores, rede ou implantação.

## Limitações conhecidas
- A pesquisa web depende de TAVILY_API_KEY.
- Groq e OpenRouter exigem credenciais, modelos e confirmação explícita de uso gratuito na configuração local; isso não comprova que o plano da conta seja gratuito.
- A escrita automática de arquivos não deve ser habilitada em servidor exposto sem controles adicionais e revisão humana.
