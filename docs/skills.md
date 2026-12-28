# VIVANT Skills Manager

## Objetivo

O Skills Manager permite pesquisar, instalar, atualizar, desabilitar e remover pacotes de instruções para os agentes. A interface principal usa Find Skill, com pesquisa pública e privada em um só lugar.

## Fontes de Skills

- **Criação local:** manifesto e instruções enviados pela interface autenticada.
- **GitHub público:** descoberta por busca pública e instalação de repositórios HTTPS.
- **GitHub privado:** descoberta nos repositórios concedidos à GitHub App. Uma seleção salva restringe a busca; sem seleção, a busca usa todos os repositórios concedidos.
- Criação local e importação ZIP permanecem apenas como APIs de manutenção, não como fluxos da interface principal.

Instalações privadas são fixadas ao commit consultado. O instalador aceita somente SKILL.md e documentos Markdown em references/.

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

A inspeção heurística sinaliza padrões relacionados a execução remota de shell, comandos destrutivos, execução dinâmica, credenciais, prompt injection, transferência externa e arquivos sensíveis. Ausência de alertas não comprova segurança. A análise é heurística e conservadora.

## Regras de instalação e execução

- Skills são ativadas automaticamente somente quando manifesto e referências não apresentam sinais de risco conhecidos. Se houver qualquer alerta, ficam desativadas.
- A rota de ativação reexecuta a análise e bloqueia Skills com alertas.
- Links simbólicos, traversal e arquivos fora da lista documental são rejeitados.
- Scripts não são executados e dependências externas não são instaladas.
- Há limites de quantidade de arquivos e tamanho total.
- Permissões declaradas não concedem permissões adicionais às ferramentas.
- O conteúdo da Skill não pode substituir instruções de sistema nem controles do orquestrador.
- Atualizações usam staging, reavaliam o conteúdo e só reativam automaticamente se continuar sem sinais de risco.
- Instalações privadas usam tokens curtos e somente leitura da GitHub App, limitados ao repositório consultado.

## Limites

A análise de segurança é heurística, não uma certificação. O parser de frontmatter é limitado. Skills não são código executável nem plugins com permissões próprias.
