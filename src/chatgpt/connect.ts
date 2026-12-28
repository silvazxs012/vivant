import { createServer } from 'node:http'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { jwtVerify, createRemoteJWKSet } from 'jose'
import { saveCredentials } from './security.js'

const PORT = 1455
const REDIRECT = `http://127.0.0.1:${PORT}/auth/callback`
const RESOURCE = 'https://api.openai.com/v1'
const ISSUER = 'https://auth.openai.com'
const SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'resource.invoke',
  'chatgpt.tokens.use.direct'
].join(' ')

const rl = createInterface({ input: stdin, output: stdout })

try {
  const password = await rl.question('Crie uma senha para proteger os tokens: ')
  if (password.length < 12) {
    throw new Error('Use uma senha com pelo menos 12 caracteres.')
  }

  const hostId = `urn:uuid:${randomUUID()}`
  const state = randomBytes(32).toString('base64url')
  const nonce = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')

  const authorization = new URL(`${ISSUER}/api/accounts/authorize`)
  authorization.search = new URLSearchParams({
    client_id: 'dynamic_agent_client',
    response_type: 'code',
    redirect_uri: REDIRECT,
    scope: SCOPES,
    resource: RESOURCE,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ext_agent_host_id: hostId,
    agent_name_hint: 'VIVANT'
  }).toString()

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', REDIRECT)
      if (url.pathname !== '/auth/callback') {
        res.writeHead(404).end('Not found')
        return
      }

      if (url.searchParams.get('state') !== state) {
        res.writeHead(400).end('State inválido.')
        return
      }

      const oauthError = url.searchParams.get('error')
      if (oauthError) {
        res.writeHead(400).end(`Autorização recusada: ${oauthError}`)
        throw new Error(`OAuth recusado: ${oauthError}`)
      }

      const code = url.searchParams.get('code')
      const clientId = url.searchParams.get('client_id')

      if (!code || !clientId || clientId === 'dynamic_agent_client') {
        res.writeHead(400).end('Registro incompleto. Tente novamente.')
        throw new Error('O callback não forneceu o client_id registrado.')
      }

      const tokenResponse = await fetch(
        `${ISSUER}/api/accounts/oauth/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: clientId,
            code,
            code_verifier: verifier,
            redirect_uri: REDIRECT,
            resource: RESOURCE
          })
        }
      )

      const tokens = await tokenResponse.json() as Record<string, any>
      if (!tokenResponse.ok) {
        throw new Error(`Falha na troca OAuth: ${JSON.stringify(tokens)}`)
      }

      if (typeof tokens.id_token !== 'string') {
        throw new Error('OpenAI não retornou um ID token válido.')
      }

      const jwks = createRemoteJWKSet(
        new URL(`${ISSUER}/.well-known/jwks.json`)
      )

      const verified = await jwtVerify(tokens.id_token, jwks, {
        issuer: ISSUER,
        audience: clientId
      })

      if (verified.payload.nonce !== nonce) {
        throw new Error('Nonce inválido no ID token.')
      }

      const scopes = String(tokens.scope || '').split(/\s+/).filter(Boolean)
      if (!scopes.includes('chatgpt.tokens.use.direct')) {
        throw new Error(
          'Sua autorização não incluiu chatgpt.tokens.use.direct. ' +
          'Não será feita nenhuma chamada de IA.'
        )
      }

      if (!tokens.access_token || !tokens.refresh_token) {
        throw new Error('Tokens de acesso ou renovação ausentes.')
      }

      const credentials = {
        client_id: clientId,
        ext_agent_host_id: hostId,
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        id_token: tokens.id_token,
        subject: String(verified.payload.sub || ''),
        email: String(verified.payload.email || ''),
        scopes,
        expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000
      }

      await saveCredentials(credentials, password)
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('VIVANT conectada ao ChatGPT. Pode fechar esta página.')

      console.log('\nConexão salva e criptografada.')
      console.log('Conta:', credentials.email || 'Conta autenticada')
      console.log('Permissão de uso do plano:', 'ATIVADA')
      console.log('Nenhuma chamada de IA foi realizada.')
      server.close()
      rl.close()
    } catch (error) {
      res.writeHead(500).end('Falha na autenticação. Veja o terminal.')
      console.error('\nErro:', error)
      server.close()
      rl.close()
    }
  })

  server.listen(PORT, '127.0.0.1', () => {
    console.log('\n===== AUTENTICAÇÃO CHATGPT =====')
    console.log('Abra este endereço no navegador:')
    console.log('\n' + authorization.toString() + '\n')
    console.log('Aguardando retorno do navegador em 127.0.0.1:' + PORT)
  })
} catch (error) {
  console.error('\nNão foi possível iniciar:', error)
  rl.close()
  process.exitCode = 1
}
