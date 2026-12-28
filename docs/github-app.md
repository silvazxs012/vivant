# GitHub App da VIVANT

A integração usa GitHub App, não PAT pessoal. Ela começa somente com leitura de metadados e conteúdo. A VIVANT não recebe permissões para criar commits, alterar branches ou mesclar PRs.

## Configuração necessária

1. Crie uma GitHub App na conta que controla os repositórios.
2. Configure permissões de repositório **Contents: Read-only** e **Metadata: Read-only**.
3. Não habilite Actions, Administration, Secrets, Workflows ou permissões de escrita.
4. Instale o app somente nos repositórios que pretende disponibilizar.
5. Gere a chave privada e configure localmente GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID e GITHUB_APP_PRIVATE_KEY.
6. Se expuser a VIVANT fora do dispositivo, configure VIVANT_API_KEY com pelo menos 32 caracteres. Em acesso local pelo navegador, a autenticação é automática quando a instância está vinculada ao loopback.

A chave privada PEM pode ser armazenada no .env local, nunca no repositório, navegador ou mensagens.

## API local

- GET /api/github/status: informa configuração e IDs selecionados.
- GET /api/github/repositories: lista repositórios concedidos à instalação.
- POST /api/github/repositories/selection: salva { "repositoryIds": [123, 456] }; uma lista vazia limpa a seleção.
- GET /api/github/skills?q=termo: pesquisa manifests SKILL.md nos repositórios concedidos. Uma seleção salva restringe a pesquisa; sem seleção, todos os repositórios concedidos são pesquisados.
- POST /api/github/skills/install: instala uma Skill a partir do commit descoberto.

Em acesso local same-origin pelo loopback, a interface não precisa de chave. Acesso remoto exige Authorization: Bearer VIVANT_API_KEY. Tokens de instalação são gerados sob demanda, limitados a Contents/Metadata read-only e, nas operações de Skill, aos repositórios selecionados. Tokens não são enviados ao navegador nem persistidos.

## Descoberta e instalação de Skills privadas

A descoberta procura SKILL.md nas árvores dos repositórios concedidos, ou somente na seleção explícita se houver. Cada resultado inclui repositório, caminho, commit SHA e blob SHA usados na leitura. Árvores truncadas são rejeitadas em vez de serem tratadas como completas.

A instalação busca somente SKILL.md e arquivos Markdown em references/, fixa a origem ao commit consultado, valida metadados e limites e executa análise de segurança sobre manifesto e referências. Skills sem sinais de risco conhecidos são ativadas automaticamente; as demais ficam desativadas. Habilitar adiciona apenas instruções textuais não confiáveis ao contexto do agente.

Scripts, binários e código dos repositórios não são executados. A habilitação não amplia permissões de ferramentas.

## Limites atuais

A GitHub App lista e seleciona repositórios e lê conteúdo autorizado. Ela não cria branches, commits ou PRs e não pode escrever no GitHub. A criação/instalação do App e a seleção inicial dos repositórios são ações do proprietário na interface do GitHub e na VIVANT.
