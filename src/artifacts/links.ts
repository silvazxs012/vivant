import { createHmac, timingSafeEqual } from 'node:crypto'

function signingSecret(): string | null {
  const secret = process.env.VIVANT_ARTIFACT_SIGNING_KEY?.trim() ||
    process.env.VIVANT_API_KEY?.trim()
  return secret && secret.length >= 32 ? secret : null
}

export function createArtifactDownloadUrl(
  workspaceId: string,
  artifactId: string,
  lifetimeSeconds = 3600
): string | null {
  const secret = signingSecret()
  if (!secret) return null
  const expires = Math.floor(Date.now() / 1000) + Math.min(
    Math.max(Math.floor(lifetimeSeconds), 60), 86400
  )
  const token = createHmac('sha256', secret)
    .update(`${workspaceId}:${artifactId}:${expires}`)
    .digest('hex')
  return `/api/artifacts/${encodeURIComponent(workspaceId)}/${encodeURIComponent(artifactId)}?expires=${expires}&token=${token}`
}

export function verifyArtifactDownloadToken(
  workspaceId: string,
  artifactId: string,
  expiresValue: string | undefined,
  token: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  const secret = signingSecret()
  if (!secret || !expiresValue || !token || !/^\d{1,12}$/.test(expiresValue) ||
      !/^[a-f0-9]{64}$/i.test(token)) return false
  const expires = Number(expiresValue)
  if (!Number.isSafeInteger(expires) || expires < nowSeconds ||
      expires > nowSeconds + 86400) return false
  const expected = createHmac('sha256', secret)
    .update(`${workspaceId}:${artifactId}:${expires}`)
    .digest()
  const supplied = Buffer.from(token, 'hex')
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}
