# Conexão Sign in with ChatGPT

A conexão usa o fluxo de autorização SIWC para aplicativos locais.

- A autorização inicial usa dynamic_agent_client apenas como ponto de registro; o client_id emitido é salvo e reutilizado nas reconexões.
- O identificador ext_agent_host_id é estável por instalação local.
- Cada autorização usa state, nonce e PKCE novos.
- O callback valida state, issuer, audience, nonce e identidade.
- Uma reconexão não pode trocar silenciosamente a conta selecionada.
- O provedor só é registrado quando o escopo chatgpt.tokens.use.direct foi efetivamente concedido.
- Tokens são criptografados e persistidos localmente.

A integração não usa senha nem cookies do ChatGPT. A senha local protege o arquivo de credenciais. Nunca envie tokens, senha ou chave de desbloqueio ao GitHub ou a mensagens.

## Desbloqueio automático

Quando existem credenciais locais, a VIVANT detecta a conexão durante a inicialização. Na primeira inicialização após a atualização, o terminal solicita uma única vez a senha local já usada para proteger a conexão. A VIVANT valida os tokens, cria data/chatgpt.autounlock.key com permissão 0600 e recriptografa as credenciais com uma chave aleatória local.

Nas próximas inicializações, o ChatGPT é desbloqueado automaticamente. CHATGPT_ENABLED não é mais necessário. A chave não é enviada ao GitHub nem armazenada no .env.

A conveniência depende das permissões do sistema operacional: alguém com acesso à mesma conta e aos arquivos do dispositivo pode acessar a chave. Proteja o aparelho e não copie o arquivo de chave para outros dispositivos. Se a chave for perdida ou corrompida depois da migração, a senha antiga não descriptografa os tokens já recriptografados. Nesse caso, reconecte a conta com npm run chatgpt:connect.

## Limites

SIWC depende de elegibilidade da conta, autorização explícita e escopos efetivamente concedidos. A assinatura não libera uma chave genérica de API nem uso ilimitado, não dá acesso irrestrito às conversas e não deve ser usada para atender outras pessoas fora dos termos autorizados.

Consulte a documentação oficial atual antes de habilitar a integração: https://developers.openai.com/siwc/token-sharing-open-source
