import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configureAutoUnlock, readAutoUnlockKey } from '../src/chatgpt/auto-unlock.js'
import { decryptCredentials, encryptCredentials, type ChatGPTCredentials } from '../src/chatgpt/security.js'

const credentials: ChatGPTCredentials = {
  client_id: 'client-id',
  ext_agent_host_id: 'urn:uuid:00000000-0000-4000-8000-000000000000',
  access_token: 'access-token',
  refresh_token: 'refresh-token',
  id_token: 'id-token',
  subject: 'subject-id',
  email: 'local@example.test',
  scopes: ['chatgpt.tokens.use.direct'],
  expires_at: Date.now() + 60_000
}

test('migra credenciais para chave local e permite ler sem senha a cada inicialização', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vivant-auto-unlock-'))
  const credentialsFile = join(directory, 'chatgpt.credentials.enc')
  const keyFile = join(directory, 'chatgpt.autounlock.key')
  const password = 'senha-local-de-teste-segura'

  try {
    await writeFile(credentialsFile, encryptCredentials(credentials, password), { mode: 0o600 })
    const key = await configureAutoUnlock(password, credentialsFile, keyFile)
    assert.match(key, /^[A-Za-z0-9_-]{43}$/)
    assert.equal(await readAutoUnlockKey(keyFile), key)

    const migrated = decryptCredentials(await readFile(credentialsFile, 'utf8'), key)
    assert.equal(migrated.refresh_token, credentials.refresh_token)
    assert.equal(migrated.subject, credentials.subject)
    assert.throws(
      () => decryptCredentials(readFileSyncForTest(credentialsFile, 'utf8'), password)
    )

    const keyMode = (await stat(keyFile)).mode & 0o777
    const credentialsMode = (await stat(credentialsFile)).mode & 0o777
    assert.equal(keyMode, 0o600)
    assert.equal(credentialsMode, 0o600)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('senha incorreta não cria chave automática nem substitui credenciais', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vivant-auto-unlock-fail-'))
  const credentialsFile = join(directory, 'chatgpt.credentials.enc')
  const keyFile = join(directory, 'chatgpt.autounlock.key')
  const encrypted = encryptCredentials(credentials, 'senha-correta-segura')

  try {
    await writeFile(credentialsFile, encrypted, { mode: 0o600 })
    await assert.rejects(
      configureAutoUnlock('senha-incorreta', credentialsFile, keyFile)
    )
    assert.equal(await readAutoUnlockKey(keyFile), null)
    assert.equal(await readFile(credentialsFile, 'utf8'), encrypted)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

// A synchronous read keeps assert.throws focused on the authentication tag check.
import { readFileSync as readFileSyncForTest } from 'node:fs'
