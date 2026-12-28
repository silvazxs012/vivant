# VIVANT — Estado do projeto

Versão: 0.4.0  
Ambiente-alvo: Termux / Node.js 24 / TypeScript  
Servidor: Hono  
Porta padrão: 8788  
Armazenamento: SQLite local

## Objetivo

Construir uma IA multiagente com orquestração, agentes especializados, provedores configuráveis, memória persistente, colaboração e ferramentas multimodais controladas.

## Implementado

- API Hono, interface web responsiva e catálogos de agentes/modelos/capacidades.
- Orquestrador com planejamento, dependências, concorrência limitada, auditoria e síntese.
- Agentes de raciocínio, pesquisa, programação, comunicação, auditoria, mídia e síntese.
- Provedores de texto: Groq e OpenRouter com configuração explícita; ChatGPT SIWC quando credenciais locais estão desbloqueadas.
- Gemini Files API para análise multimodal de imagem, vídeo, áudio e PDF.
- Memória SQLite/FTS5, consolidação, relações, revisão de conflitos e gestão autenticada.
- Workspaces com histórico multi-turno, tarefas, decisões, feedback e anexos.
- Find Skill unificado: busca pública e privada nos repositórios concedidos à GitHub App; instalação documental e ativação automática apenas sem sinais de risco.
- GitHub App limitada a Contents/Metadata read-only; busca todos os repositórios concedidos quando não há seleção explícita.
- Geração e edição de imagens via OpenAI Images API.
- Geração de vídeos via Replicate; edição e combinação com áudio via FFmpeg.
- Geração de voz via OpenAI Realtime API; edição de áudio via FFmpeg.
- Criação local de PDF, DOCX, PPTX e XLSX.
- Autoaperfeiçoamento por roteamento adaptativo baseado em feedback explícito, amostra mínima e métricas registradas.

## Segurança operacional

- O servidor escuta em 127.0.0.1 por padrão.
- Para escutar em endereço não local, configure VIVANT_API_KEY com pelo menos 32 caracteres.
- Acesso same-origin pelo navegador no loopback dispensa chave manual.
- Instâncias expostas fora do dispositivo exigem VIVANT_API_KEY para chat e rotas administrativas.
- project.write fica desativado por padrão; habilite apenas em ambiente controlado com VIVANT_ALLOW_PROJECT_WRITE=true.
- Tokens ChatGPT e chave de desbloqueio automático ficam em arquivos locais ignorados pelo Git.
- Nunca versione .env, bancos locais, anexos, credenciais ou tokens.

## Configuração externa

- Groq: GROQ_API_KEY, GROQ_MODEL e GROQ_FREE_TIER_CONFIRMED=true.
- OpenRouter: OPENROUTER_API_KEY, OPENROUTER_MODEL e OPENROUTER_FREE_TIER_CONFIRMED=true; somente modelos identificados como gratuitos são aceitos.
- ChatGPT: conexão SIWC autorizada e credenciais locais; desbloqueio automático após a configuração inicial.
- Imagens e voz: OPENAI_API_KEY.
- Análise multimodal: GEMINI_API_KEY.
- Vídeo: REPLICATE_API_TOKEN e REPLICATE_VIDEO_MODEL.
- Edição de áudio/vídeo: FFmpeg instalado e disponível no PATH ou em FFMPEG_PATH.
- Pesquisa web: TAVILY_API_KEY.

Chaves externas não são criadas pela VIVANT. Cada serviço continua sujeito às regras, cotas, elegibilidade e cobrança do respectivo provedor.

## Limitações conhecidas

- A assinatura ChatGPT/SIWC não substitui chaves de API externas nem oferece uso ilimitado.
- A geração de documentos está implementada; edição de documentos Office existentes não está.
- Skills são instruções documentais não confiáveis, não código executável.
- A integração GitHub App não tem permissão para escrever, criar branches, commits ou PRs.
- O roteamento adaptativo só altera a ordem de provedores com base em feedback medido; não modifica modelos, prompts, Skills ou código.
- Testes automatizados não comprovam disponibilidade real de provedores externos.

## Verificações

Execute npm ci, npm test, npm run check, npm run build e npm audit no ambiente de atualização. Depois valide no Termux os provedores e recursos que dependem de credenciais, FFmpeg e rede.
