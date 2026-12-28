# VIVANT Skills Manager

## Objetivo

O Skills Manager instala, valida, ativa, desativa, atualiza e remove
pacotes de instruções para os agentes da VIVANT.

## Instalação

A instalação é feita pelo método `installFromGitHub`:

- Aceita repositórios públicos HTTPS do GitHub.
- Pode receber o caminho de uma pasta específica dentro do repositório.
- Exige um `SKILL.md` com frontmatter.
- Registra repositório, caminho e commit de origem.
- Não ativa a skill automaticamente.

## Formato de SKILL.md

Campos aceitos no frontmatter:

| Campo | Obrigatório | Descrição |
|---|---|---|
| name | Sim | Identificador em minúsculas e hífens |
| description | Sim | Descrição da finalidade |
| category | Não | Categoria controlada: general, development, research, writing, design, media, productivity, data ou other |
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

Os campos `agents`, `permissions`, `version` e os limites de versão
são extensões específicas da VIVANT. O parser atual aceita um
subconjunto simples de YAML, não todo o padrão YAML.

## Referências

A skill pode vincular arquivos Markdown em `references/`:

    Consulte o [guia](references/guide.md).

Somente referências Markdown explicitamente vinculadas são carregadas.
O gerenciador limita a leitura a cinco arquivos, 12 KB por arquivo e
40 KB no total.

Referências são conteúdo externo não confiável, assim como o SKILL.md.

## Atualização

`updateFromGitHub`:

- Exige que a skill já esteja instalada.
- Confere o repositório de origem quando registrado.
- Valida a nova versão e a compatibilidade.
- Preserva o estado ativado/desativado.
- Registra o novo commit.
- Usa staging e tenta restaurar a instalação anterior se a troca falhar.

## Segurança e limites atuais

- Skills são desativadas por padrão.
- Links simbólicos são rejeitados durante a cópia.
- Há limites de quantidade de arquivos e tamanho total.
- Scripts não são executados.
- Dependências externas não são instaladas.
- Permissões são declarações; ainda não representam um sandbox ou
  autorização efetiva de ferramentas.
- O conteúdo das skills e referências não pode substituir as
  instruções de sistema nem os controles do orquestrador.
- A instalação por GitHub usa clone raso da branch padrão.
- Não há interface administrativa HTTP para gerenciar skills.

## Próximas evoluções

- Parser completo do frontmatter do padrão Agent Skills.
- Gerenciamento explícito de dependências.
- Permissões efetivas integradas ao sistema de ferramentas.
- Interface administrativa autenticada.
- Atualização por branch ou tag escolhida.


## Descoberta pública (Find Skill)

A rota autenticada `GET /api/skills/discover?q=...` pesquisa repositórios
públicos no GitHub, inspeciona árvores não truncadas e procura até três
manifestos `SKILL.md` por repositório. A busca limita a oito repositórios e
retorna até quinze candidatos, ordenados por estrelas.

Cada resultado inclui repositório, caminho, versão, estrelas e alertas
heurísticos encontrados no manifesto. A análise é preliminar: ausência de
alertas não significa que a skill seja segura. A rota
`POST /api/skills/install-github` instala a skill escolhida a partir do
repositório público. A instalação continua desativada por padrão; o usuário
deve revisar o conteúdo antes de habilitá-la.

A descoberta usa a API pública do GitHub sem autenticação e está sujeita aos
limites de taxa do GitHub. Resultados podem não aparecer se a API limitar
requisições ou se o repositório tiver árvore truncada. Nenhum script ou
dependência da skill é executado/instalado pela descoberta ou instalação.


## Criação local

O endpoint autenticado `POST /api/skills` recebe `{ "content": "..." }`
com o manifesto e as instruções completas de `SKILL.md`. O conteúdo é
validado com os mesmos limites de nome, versão, agentes, permissões e
compatibilidade das skills importadas. A instalação é atômica por staging,
não sobrescreve uma skill existente e começa desativada. O editor da interface
usa esse endpoint; não executa código nem instala dependências.


## Atualização pela interface

Skills com origem GitHub registrada podem ser atualizadas pelo endpoint
autenticado `POST /api/skills/:id/update-github`. A API exige que repositório
e caminho correspondam exatamente à origem registrada, preserva o estado
ativado/desativado e utiliza staging com restauração em caso de falha.


## Importação ZIP

O endpoint autenticado `POST /api/skill-archives/import` aceita um arquivo
ZIP de até 5 MB com `SKILL.md` na raiz ou dentro de uma única pasta superior.
O extrator aceita somente arquivos documentais Markdown, até 100 entradas,
1 MB descompactado e 30 KB por documento. Rejeita traversal, links simbólicos,
arquivos executáveis, entradas criptografadas, ZIP64, métodos desconhecidos,
taxas de compressão excessivas e checksums incorretos. A Skill instalada
permanece desativada.


O campo opcional `category` é validado contra a lista controlada acima.
Skills antigas sem categoria são tratadas como `general`. A biblioteca exibe
categoria, versão, agentes autorizados e permissões declaradas.


## Revisão heurística de segurança

Ao abrir os documentos de uma Skill instalada, a interface também executa
uma inspeção heurística sobre o manifesto e as referências vinculadas. Ela
sinaliza padrões relacionados a execução remota de shell, comandos
destrutivos, execução dinâmica, credenciais, prompt injection, transferência
externa e arquivos sensíveis. O relatório distingue sinais de risco alto,
itens para revisão e ausência de padrões conhecidos. Nenhuma dessas classes
certifica segurança; toda Skill continua exigindo revisão humana.
