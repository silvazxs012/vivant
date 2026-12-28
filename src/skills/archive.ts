import { inflateRawSync } from 'node:zlib'

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const MAX_ARCHIVE_BYTES = 5 * 1024 * 1024
const MAX_FILES = 100
const MAX_UNCOMPRESSED_BYTES = 1024 * 1024
const MAX_FILE_BYTES = 30 * 1024

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function decodeName(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('O ZIP contém um nome de arquivo que não é UTF-8 válido.')
  }
}

function decodeText(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('Um documento do ZIP não contém texto UTF-8 válido.')
  }
}

function normalizeArchiveFiles(files: Map<string, string>): Record<string, string> {
  if (files.has('SKILL.md')) return Object.fromEntries(files)

  const prefixes = new Set([...files.keys()].map(path => path.split('/')[0]))
  if (prefixes.size !== 1) {
    throw new Error('O ZIP deve conter SKILL.md na raiz ou em uma única pasta superior.')
  }
  const prefix = [...prefixes][0] + '/'
  const normalized = new Map<string, string>()
  for (const [path, content] of files) {
    if (!path.startsWith(prefix)) {
      throw new Error('Estrutura de pasta inválida no ZIP.')
    }
    const relative = path.slice(prefix.length)
    if (!relative || normalized.has(relative)) {
      throw new Error('O ZIP contém caminhos duplicados ou inválidos.')
    }
    normalized.set(relative, content)
  }
  if (!normalized.has('SKILL.md')) {
    throw new Error('O ZIP não contém SKILL.md.')
  }
  return Object.fromEntries(normalized)
}

export function extractSkillArchive(input: Uint8Array): Record<string, string> {
  const bytes = Buffer.from(input)
  if (bytes.length < 22 || bytes.length > MAX_ARCHIVE_BYTES) {
    throw new Error('O ZIP deve ter entre 22 bytes e 5 MB.')
  }

  const searchStart = Math.max(0, bytes.length - 22 - 0xffff)
  let eocd = -1
  for (let offset = bytes.length - 22; offset >= searchStart; offset--) {
    if (bytes.readUInt32LE(offset) === EOCD_SIGNATURE) {
      const commentLength = bytes.readUInt16LE(offset + 20)
      if (offset + 22 + commentLength === bytes.length) {
        eocd = offset
        break
      }
    }
  }
  if (eocd < 0) throw new Error('Estrutura ZIP inválida ou diretório central ausente.')

  const disk = bytes.readUInt16LE(eocd + 4)
  const centralDisk = bytes.readUInt16LE(eocd + 6)
  const entriesOnDisk = bytes.readUInt16LE(eocd + 8)
  const entryCount = bytes.readUInt16LE(eocd + 10)
  const centralSize = bytes.readUInt32LE(eocd + 12)
  const centralOffset = bytes.readUInt32LE(eocd + 16)
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount) {
    throw new Error('ZIP dividido em múltiplos volumes não é permitido.')
  }
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('ZIP64 não é suportado; use um arquivo ZIP convencional.')
  }
  if (entryCount < 1 || entryCount > MAX_FILES ||
      centralOffset + centralSize > eocd) {
    throw new Error('O ZIP excede os limites de entradas ou possui diretório inválido.')
  }

  const files = new Map<string, string>()
  let cursor = centralOffset
  let totalUncompressed = 0

  for (let index = 0; index < entryCount; index++) {
    if (cursor + 46 > centralOffset + centralSize ||
        bytes.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error('Entrada inválida no diretório central do ZIP.')
    }

    const madeBy = bytes.readUInt16LE(cursor + 4)
    const flags = bytes.readUInt16LE(cursor + 8)
    const method = bytes.readUInt16LE(cursor + 10)
    const expectedCrc = bytes.readUInt32LE(cursor + 16)
    const compressedSize = bytes.readUInt32LE(cursor + 20)
    const uncompressedSize = bytes.readUInt32LE(cursor + 24)
    const nameLength = bytes.readUInt16LE(cursor + 28)
    const extraLength = bytes.readUInt16LE(cursor + 30)
    const commentLength = bytes.readUInt16LE(cursor + 32)
    const startDisk = bytes.readUInt16LE(cursor + 34)
    const externalAttributes = bytes.readUInt32LE(cursor + 38)
    const localOffset = bytes.readUInt32LE(cursor + 42)
    const recordEnd = cursor + 46 + nameLength + extraLength + commentLength
    if (recordEnd > centralOffset + centralSize || startDisk !== 0 ||
        compressedSize === 0xffffffff || uncompressedSize === 0xffffffff ||
        localOffset === 0xffffffff) {
      throw new Error('Entrada ZIP inválida ou ZIP64 não suportado.')
    }

    const name = decodeName(bytes.subarray(cursor + 46, cursor + 46 + nameLength))
    cursor = recordEnd
    if (!name || name.startsWith('/') || name.includes('\\') ||
        /^[A-Za-z]:/.test(name) ||
        name.split('/').some(part => part === '..' || part === '.')) {
      throw new Error('O ZIP contém caminho absoluto ou tentativa de traversal.')
    }

    const unixMode = madeBy >>> 8 === 3 ? (externalAttributes >>> 16) & 0xf000 : 0
    if (unixMode === 0xa000) throw new Error('Links simbólicos não são permitidos no ZIP.')
    if (flags & 0x0001) throw new Error('Arquivos ZIP criptografados não são permitidos.')
    if (method !== 0 && method !== 8) throw new Error('O ZIP usa um método de compressão não suportado.')
    if (uncompressedSize > MAX_FILE_BYTES ||
        totalUncompressed + uncompressedSize > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('O ZIP excede o limite de tamanho descompactado.')
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > 100) {
      throw new Error('A taxa de compressão do ZIP excede o limite de segurança.')
    }
    if (name.endsWith('/')) continue
    if (files.has(name)) throw new Error('O ZIP contém arquivos duplicados.')

    const normalizedPath = name.replace(/\\/g, '/')
    if (normalizedPath !== 'SKILL.md' &&
        !(normalizedPath.startsWith('references/') &&
          normalizedPath.endsWith('.md') &&
          !normalizedPath.split('/').some(part => !part || part === '.' || part === '..'))) {
      throw new Error('O ZIP só pode conter SKILL.md e referências Markdown.')
    }

    if (localOffset + 30 > centralOffset ||
        bytes.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
      throw new Error('Cabeçalho local inválido no ZIP.')
    }
    const localFlags = bytes.readUInt16LE(localOffset + 6)
    const localMethod = bytes.readUInt16LE(localOffset + 8)
    const localNameLength = bytes.readUInt16LE(localOffset + 26)
    const localExtraLength = bytes.readUInt16LE(localOffset + 28)
    const localName = decodeName(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength))
    if (localFlags !== flags || localMethod !== method || localName !== name) {
      throw new Error('Cabeçalho local e diretório central do ZIP não correspondem.')
    }
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const dataEnd = dataStart + compressedSize
    if (dataEnd > centralOffset) throw new Error('Dados do arquivo ultrapassam o diretório central.')

    const compressed = bytes.subarray(dataStart, dataEnd)
    let output: Buffer
    try {
      output = method === 0
        ? Buffer.from(compressed)
        : inflateRawSync(compressed, { maxOutputLength: MAX_FILE_BYTES })
    } catch {
      throw new Error('Não foi possível descompactar um arquivo do ZIP.')
    }
    if (output.length !== uncompressedSize || crc32(output) !== expectedCrc) {
      throw new Error('Tamanho ou checksum inválido em um arquivo do ZIP.')
    }
    totalUncompressed += output.length
    files.set(normalizedPath, decodeText(output))
  }

  if (cursor !== centralOffset + centralSize) {
    throw new Error('O diretório central do ZIP contém dados inesperados.')
  }
  return normalizeArchiveFiles(files)
}
