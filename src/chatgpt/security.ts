import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync
} from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export interface ChatGPTCredentials {
  client_id: string
  ext_agent_host_id: string
  access_token: string
  refresh_token: string
  id_token: string
  subject: string
  email: string
  scopes: string[]
  expires_at: number
}

const FILE = 'data/chatgpt.credentials.enc'

export function encryptCredentials(
  value: ChatGPTCredentials,
  password: string
): string {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(password, salt, 32)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final()
  ])

  return JSON.stringify({
    version: 1,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: encrypted.toString('base64')
  })
}

export function decryptCredentials(
  content: string,
  password: string
): ChatGPTCredentials {
  const item = JSON.parse(content)
  if (item.version !== 1) throw new Error('Versão de credenciais desconhecida.')

  const key = scryptSync(password, Buffer.from(item.salt, 'base64'), 32)
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(item.iv, 'base64')
  )

  decipher.setAuthTag(Buffer.from(item.tag, 'base64'))

  const clear = Buffer.concat([
    decipher.update(Buffer.from(item.data, 'base64')),
    decipher.final()
  ])

  return JSON.parse(clear.toString('utf8'))
}

export async function saveCredentials(
  value: ChatGPTCredentials,
  password: string
): Promise<void> {
  const directory = dirname(FILE)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700)
  const temporary = `${FILE}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`

  await writeFile(temporary, encryptCredentials(value, password), {
    flag: 'wx',
    mode: 0o600
  })
  try {
    await chmod(temporary, 0o600)
    await rename(temporary, FILE)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}

export async function readEncryptedCredentials(): Promise<string> {
  return readFile(FILE, 'utf8')
}

export async function credentialsExist(): Promise<boolean> {
  try {
    await readFile(FILE)
    return true
  } catch {
    return false
  }
}
