# Arquitetura VIVANT

A VIVANT utiliza uma API Hono com orquestração multiagente e armazenamento local SQLite.

## Componentes implementados
1. **API:** rotas de saúde, catálogo de modelos, catálogo de agentes e chat.
2. **Orquestrador:** classifica o pedido, cria plano de tarefas, valida dependências e executa até três tarefas simultaneamente.
3. **Agentes:** raciocínio, pesquisa, programação, comunicação, auditoria e síntese.
4. **Provedores:** registro ativo limitado a Groq e OpenRouter; adaptadores adicionais não são automaticamente habilitados.
5. **Ferramentas:** registro com validação de argumentos, autorização por agente, timeout, limite de saída e trilha de auditoria.
6. **Workspace:** persiste planos, tarefas, mensagens, decisões e chamadas de ferramentas.
7. **Memória:** SQLite/FTS5, escopos global/agente/workspace, relações, recuperação e exportação Markdown.
8. **Skills:** instalação versionada, validação de permissões e conteúdo tratado como não confiável.

## Fluxo de execução
O planejador define tarefas especializadas e dependências. Especialistas independentes podem executar em paralelo. Auditoria e síntese aguardam as tarefas das quais dependem. A síntese produz a resposta final única.

## Limites de segurança
- O servidor é local por padrão; exposição remota exige chave de API.
- A rota de chat valida Bearer token quando VIVANT_API_KEY está definida.
- Escrita no projeto é desativada por padrão e depende de VIVANT_ALLOW_PROJECT_WRITE=true.
- Skills, memórias, contribuições de agentes e resultados de ferramentas são tratados como dados não confiáveis.
- Credenciais e dados locais não devem ser enviados ao repositório.

Consulte `.env.example` para as variáveis atualmente suportadas.


## Catálogo central de capacidades

`GET /api/capabilities` e a tela Capacidades publicam o estado das funções
nativas e das integrações. Cada capacidade é classificada como disponível,
dependente de configuração ou planejada. O catálogo evita confundir uma
integração existente com um fluxo completo: geração de imagens e análise de
imagens/vídeos são integrações separadas; edição de imagem/vídeo, geração de
vídeo, documentos e áudio permanecem planejados até haver implementação e
testes funcionais próprios.


## Edição de imagens

A rota autenticada `POST /api/media/images/edit` recebe imagem PNG/JPEG/WebP
e instrução textual, valida tipo e tamanho, e encaminha a edição para
`/v1/images/edits` do provedor configurado em `OPENAI_API_KEY`.
O resultado é retornado como imagem PNG em base64 para a interface. A operação
depende de cota e disponibilidade do provedor; não altera o arquivo original.


## Transcrição e análise de áudio

A rota autenticada `POST /api/media/analyze/audio` recebe MP3, WAV, M4A,
AAC, OGG, WebM ou FLAC (até 20 MB). O arquivo é enviado pela Files API do
Gemini, aguardado até ficar ativo, analisado com a instrução do usuário e
removido do provedor após a resposta. A capacidade depende de
`GEMINI_API_KEY`; geração de voz e edição de áudio permanecem planejadas.
