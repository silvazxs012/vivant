# VIVANT — Estado do projeto

Versão: 0.1.0
Ambiente: Termux / Node.js / TypeScript
Servidor: Hono
Porta padrão: 8788

## Objetivo
Construir uma IA multiagente com modelos de diferentes provedores,
orquestração central, colaboração, memória e ferramentas.

## Etapa atual
Etapa 1 — Fundação do projeto.

## Próximos componentes
- Adaptadores de modelos
- Orquestrador central
- Agentes especializados
- Neural Workspace
- Comunicação entre agentes
- Memória compartilhada
- Ferramentas e avaliação

## Implementação da Etapa 3
- Catálogo inicial com seis agentes: raciocínio, pesquisa, programação, comunicação, auditoria e síntese.
- Roteador seleciona especialista conforme o pedido.
- Orquestrador executa especialista, auditoria e síntese.
- Rota POST /api/chat utiliza o orquestrador.
- Rota GET /api/agents lista os agentes.
- Os agentes ainda compartilham o provedor configurado. Integração de vários provedores permanece pendente.
