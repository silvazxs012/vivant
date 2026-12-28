# VIVANT Skills Manager

## Objetivo

O Skills Manager permite descobrir, criar, importar, instalar, revisar, habilitar, desabilitar, atualizar e remover pacotes de instruções para os agentes da VIVANT.

## Fontes de Skills

- **Criação local:** manifesto e instruções enviados pela interface autenticada.
- **GitHub público:** descoberta por busca pública e instalação de repositórios HTTPS.
- **GitHub privado:** descoberta e instalação em repositórios explicitamente selecionados na GitHub App.
- **ZIP:** importação de pacotes documentais com limites de tamanho e conteúdo.

Instalações privadas são fixadas ao commit consultado. O instalador aceita somente SKILL.md e documentos Markdown em references/. A Skill começa desativada.

## Formato de SKILL.md

Campos aceitos no frontmatter:

| Campo | Obrigatório | Descrição |
|---|---|---|
| name | Sim | Identificador em minúsculas e hífens |
| description | Sim | Descrição da finalidade |
| category | Não | general, development, research, writing, design, media, productivity, data ou other |
| version | Não | Versão semântica, padrão 1.0.0 |
| agents | Não | Agentes autorizados |
| permissions | Não | Permissões declarativas reconhecidas |
| minVivantVersion | Não | Versão mínima da VIVANT |
| maxVivantVersion | Não | Versão máxima da VIVANT |

Exemplo:

    ---
    name: analise-tecnica
    description: Apoia análises técnicas.
    version: 1.0.0
    agents: [programming, reasoning]
    permissions: [read_workspace]
    minVivantVersion: 0.1.0
    ---

    Instruções da skill.

O parser atual aceita um subconjunto simples de YAML, não todo o padrão YAML.

## Referências

A Skill pode vincular arquivos Markdown em references/. Somente referências explicitamente vinculadas são carregadas, com limite de cinco arquivos, 12 KB por arquivo e 40 KB no total.

Referências e SKILL.md são conteúdo externo não confiável.

## Revisão de segurança

A inspeção heurística sinaliza padrões relacionados a execução remota de shell, comandos destrutivos, execução dinâmica, credenciais, prompt injection, transferência externa e arquivos sensíveis. Ausência de alertas não comprova segurança. Toda Skill exige revisão humana.

## Regras de instalação e execução

- Skills começam desativadas e só entram no contexto após habilitação explícita.
- Links simbólicos, traversal e arquivos fora da lista documental são rejeitados.
- Scripts não são executados e dependências externas não são instaladas.
- Há limites de quantidade de arquivos e tamanho total.
- Permissões declaradas não concedem permissões adicionais às ferramentas.
- O conteúdo da Skill não pode substituir instruções de sistema nem controles do orquestrador.
- Atualizações usam staging, preservam o estado habilitado/desabilitado e registram o novo commit.
- Instalações privadas usam tokens curtos e somente leitura da GitHub App, limitados aos repositórios selecionados.

## Limites

A análise de segurança é heurística, não uma certificação. O parser de frontmatter é limitado. Skills não são código executável nem plugins com permissões próprias.
