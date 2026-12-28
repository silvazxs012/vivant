import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { decryptCredentials, encryptCredentials } from './security.js'

const CREDENTIALS_FILE = 'data/chatgpt.credentials.enc'
const AUTO_UNLOCK_FILE = 'data/chatgpt.autounlock.key'

async function writePrivateFile(path: string, content: string): Promise<void> {
  const directory = dirname(path)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700)
  const temporary = `${path}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
  await writeFile(temporary, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
  try {
    await chmod(temporary, 0o600)
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}

export async function readAutoUnlockKey(
  keyFile = AUTO_UNLOCK_FILE
): Promise<string | null> {
  try {
    const key = (await readFile(keyFile, 'utf8')).trim()
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) {
      throw new Error('A chave local de desbloqueio automático está inválida.')
    }
    return key
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * Migra a conexão existente para uma chave aleatória local. A chave e o arquivo
 * criptografado ficam restritos ao usuário do sistema (permissão 0600).
 */
export async function configureAutoUnlock(
  password: string,
  credentialsFile = CREDENTIALS_FILE,
  keyFile = AUTO_UNLOCK_FILE
): Promise<string> {
  if (!password) throw new Error('A senha local não pode estar vazia.')
  const encrypted = await readFile(credentialsFile, 'utf8')
  const credentials = decryptCredentials(encrypted, password)
  const key = randomBytes(32).toString('base64url')

  // Gravar a chave primeiro permite recuperar uma interrupção: se a migração
  // não terminar, o próximo início pode solicitar a senha antiga novamente.
  await writePrivateFile(keyFile, key)
  await writePrivateFile(credentialsFile, encryptCredentials(credentials, key))
  return key
}
