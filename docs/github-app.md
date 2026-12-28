# GitHub App da VIVANT

A integração usa GitHub App, não PAT pessoal. Ela começa somente com leitura de metadados e conteúdo. A VIVANT não recebe permissões para criar commits, alterar branches ou mesclar PRs.

## Configuração necessária

1. Crie uma GitHub App na conta que controla os repositórios.
2. Configure permissões de repositório **Contents: Read-only** e **Metadata: Read-only**.
3. Não habilite Actions, Administration, Secrets, Workflows ou permissões de escrita.
4. Instale o app somente nos repositórios que pretende disponibilizar.
5. Gere a chave privada e configure localmente:
   - `GITHUB_APP_ID`
   - `GITHUB_APP_INSTALLATION_ID`
   - `GITHUB_APP_PRIVATE_KEY` (PEM; em .env pode usar `\\n` para quebras de linha)
6. Configure também `VIVANT_API_KEY` com pelo menos 32 caracteres.

## API local

- `GET /api/github/status`: informa se a configuração existe e quais IDs foram selecionados.
- `GET /api/github/repositories`: lista os repositórios concedidos à instalação.
- `POST /api/github/repositories/selection`: salva `{"repositoryIds":[123,456]}`; uma lista vazia limpa a seleção.

Todas as rotas exigem a chave Bearer da VIVANT. O token de instalação é gerado sob demanda, limitado a Contents/Metadata read-only e, para operações futuras, à seleção explícita de repositórios. Tokens não são enviados ao navegador nem persistidos.

## Limites atuais

A integração lista e seleciona repositórios; ela ainda não cria branches, commits ou PRs. A criação do GitHub App e sua instalação são ações que o proprietário precisa fazer na interface do GitHub. Nunca coloque a chave privada no repositório ou em mensagens.


## Descoberta de skills em repositórios privados

Depois de selecionar os repositórios, `GET /api/github/skills` procura arquivos `SKILL.md` nos trees dos repositórios selecionados. Cada resultado inclui o commit SHA e o blob SHA usados na leitura, além do conteúdo para inspeção humana. Árvores truncadas são rejeitadas em vez de serem tratadas como completas.

A interface mostra o conteúdo como texto não confiável. A descoberta não instala nem ativa skills. A instalação privada e a revisão/aprovação antes de habilitar continuam separadas; scripts não são executados.


## Instalação privada com revisão

A interface permite instalar um manifesto descoberto em um commit específico. A instalação baixa somente `SKILL.md` e Markdown em `references/`, valida metadados, limites e compatibilidade, grava o commit de origem e deixa a skill **desativada**.

Em `GitHub → Skills instaladas`, a pessoa pode revisar, habilitar, desabilitar ou remover a skill. Habilitar adiciona apenas instruções textuais não confiáveis ao contexto do agente. A VIVANT não executa scripts, binários ou código dos repositórios. A habilitação é uma ação explícita e não altera permissões de ferramentas.
