# Conexão Sign in with ChatGPT

A conexão segue o fluxo documentado para aplicativos open-source executados localmente.

- A primeira autorização usa `dynamic_agent_client` apenas como ponto de registro; o `client_id` emitido é salvo e reutilizado nas reconexões.
- O identificador `ext_agent_host_id` é estável por instalação local e não contém dados pessoais.
- Cada autorização usa `state`, `nonce` e PKCE novos.
- O callback valida estado, issuer, audience, nonce e identidade; reconexão não pode trocar silenciosamente a conta selecionada.
- O token de uso do plano só é aceito quando `chatgpt.tokens.use.direct` está entre os escopos concedidos.
- Tokens são criptografados e persistidos localmente. Não devem ser copiados para servidores remotos, logs, repositórios ou compartilhados com outras pessoas.

A integração não usa senha nem cookies do ChatGPT. A senha solicitada pelo comando `npm run chatgpt:connect` protege o arquivo local de credenciais.

## Limites

O SIWC não concede uso ilimitado, não libera acesso às conversas da conta e não pode ser usado para atender pedidos de outras pessoas com a assinatura conectada. Requisições devem partir do runtime local controlado pela própria pessoa e atender à atividade autorizada dessa conta. Uso em segundo plano exige consentimento expresso.

Consulte a documentação oficial atual antes de habilitar a integração: https://developers.openai.com/siwc/token-sharing-open-source
