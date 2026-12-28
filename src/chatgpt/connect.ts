import { createServer } from 'node:http'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { jwtVerify, createRemoteJWKSet } from 'jose'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { configureAutoUnlock } from './auto-unlock.js'
import {
  saveCredentials,
  readEncryptedCredentials,
  decryptCredentials,
  credentialsExist,
  type ChatGPTCredentials
} from './security.js'

const PORT = 1455
const REDIRECT = `http://127.0.0.1:${PORT}/auth/callback`
const RESOURCE = 'https://api.openai.com/v1'
const ISSUER = 'https://auth.openai.com'
const HOST_FILE = 'data/chatgpt-host-id'
const SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'resource.invoke',
  'chatgpt.tokens.use.direct'
].join(' ')

const rl = createInterface({ input: stdin, output: stdout })

async function getStableHostId(): Promise<string> {
  try {
    const existing = (await readFile(HOST_FILE, 'utf8')).trim()
    if (/^urn:uuid:[0-9a-f-]{36}$/i.test(existing)) return existing
    throw new Error('Identificador local do host inválido.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const hostId = `urn:uuid:${randomUUID()}`
  await mkdir(dirname(HOST_FILE), { recursive: true, mode: 0o700 })
  const temporary = `${HOST_FILE}.${process.pid}.tmp`
  await writeFile(temporary, hostId, { mode: 0o600, flag: 'wx' })
  await chmod(temporary, 0o600)
  await rename(temporary, HOST_FILE)
  return hostId
}

try {
  const hasCredentials = await credentialsExist()
  const password = await rl.question(
    hasCredentials
      ? 'Digite a senha local para desbloquear sua conexão ChatGPT: '
      : 'Crie uma senha local para proteger os tokens: '
  )
  if (password.length < 12) {
    throw new Error('Use uma senha com pelo menos 12 caracteres.')
  }

  let previous: ChatGPTCredentials | null = null
  if (hasCredentials) {
    previous = decryptCredentials(await readEncryptedCredentials(), password)
    if (!previous.client_id || !previous.subject) {
      throw new Error('A conexão salva não contém uma identidade válida.')
    }
  }

  const hostId = previous?.ext_agent_host_id || await getStableHostId()
  const state = randomBytes(32).toString('base64url')
  const nonce = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const clientIdForAttempt = previous?.client_id || 'dynamic_agent_client'

  const authorization = new URL(`${ISSUER}/api/accounts/authorize`)
  const params: Record<string, string> = {
    client_id: clientIdForAttempt,
    response_type: 'code',
    redirect_uri: REDIRECT,
    scope: SCOPES,
    resource: RESOURCE,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ext_agent_host_id: hostId
  }
  if (previous) {
    params.id_token_hint = previous.id_token
    if (previous.email) params.login_hint = previous.email
  } else {
    params.agent_name_hint = 'VIVANT'
  }
  authorization.search = new URLSearchParams(params).toString()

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
        res.writeHead(400).end('Autorização recusada. Você pode fechar esta página.')
        throw new Error(`OAuth recusado: ${oauthError}`)
      }

      const code = url.searchParams.get('code')
      const returnedClientId = url.searchParams.get('client_id')
      if (!code) {
        res.writeHead(400).end('Código de autorização ausente.')
        throw new Error('O callback não forneceu um código de autorização.')
      }

      let issuedClientId: string
      if (previous) {
        if (returnedClientId && returnedClientId !== previous.client_id) {
          throw new Error('O callback retornou outro client_id; conexão anterior preservada.')
        }
        issuedClientId = previous.client_id
      } else {
        if (!returnedClientId || returnedClientId === 'dynamic_agent_client') {
          throw new Error('Registro dinâmico incompleto: client_id emitido ausente.')
        }
        issuedClientId = returnedClientId
      }

      const tokenResponse = await fetch(
        `${ISSUER}/api/accounts/oauth/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: issuedClientId,
            code,
            code_verifier: verifier,
            redirect_uri: REDIRECT,
            resource: RESOURCE
          })
        }
      )

      const tokens = await tokenResponse.json() as Record<string, unknown>
      if (!tokenResponse.ok) {
        throw new Error(`Falha na troca OAuth: HTTP ${tokenResponse.status}`)
      }

      if (typeof tokens.id_token !== 'string') {
        throw new Error('OpenAI não retornou um ID token válido.')
      }

      const jwks = createRemoteJWKSet(
        new URL(`${ISSUER}/.well-known/jwks.json`)
      )
      const verified = await jwtVerify(tokens.id_token, jwks, {
        issuer: ISSUER,
        audience: issuedClientId
      })

      if (verified.payload.nonce !== nonce) {
        throw new Error('Nonce inválido no ID token.')
      }
      if (previous && verified.payload.sub !== previous.subject) {
        throw new Error('A conta autenticada difere da conta selecionada; conexão anterior preservada.')
      }

      const scopes = String(tokens.scope || '').split(/\s+/).filter(Boolean)
      if (!scopes.includes('chatgpt.tokens.use.direct')) {
        throw new Error(
          'A autorização não incluiu chatgpt.tokens.use.direct. ' +
          'Nenhuma chamada de IA será realizada.'
        )
      }
      if (typeof tokens.access_token !== 'string' ||
          typeof tokens.refresh_token !== 'string') {
        throw new Error('Tokens de acesso ou renovação ausentes.')
      }

      const credentials: ChatGPTCredentials = {
        client_id: issuedClientId,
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
      await configureAutoUnlock(password)
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('VIVANT conectada ao ChatGPT. Pode fechar esta página.')

      console.log('\nConexão salva localmente e criptografada.')
      console.log('Conta:', credentials.email || 'Conta autenticada')
      console.log('Permissão de uso do plano:', 'ATIVADA')
      console.log('Host local estável preservado.')
      server.close()
      rl.close()
    } catch (error) {
      if (!res.headersSent) res.writeHead(500).end('Falha na autenticação. Veja o terminal.')
      console.error('\nErro:', error instanceof Error ? error.message : 'Falha desconhecida.')
      server.close()
      rl.close()
    }
  })

  server.listen(PORT, '127.0.0.1', () => {
    console.log('\n===== AUTENTICAÇÃO CHATGPT =====')
    console.log('Abra este endereço no navegador:')
    console.log('\n' + authorization.toString() + '\n')
    console.log('Aguardando retorno em 127.0.0.1:' + PORT)
  })
} catch (error) {
  console.error('\nNão foi possível iniciar:', error instanceof Error ? error.message : 'Falha desconhecida.')
  rl.close()
  process.exitCode = 1
}
