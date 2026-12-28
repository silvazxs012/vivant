import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { extractSkillArchive } from '../src/skills/archive.js'

function checksum(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function makeZip(entries: Array<[string, string]>): Buffer {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, value] of entries) {
    const nameBytes = Buffer.from(name, 'utf8')
    const raw = Buffer.from(value, 'utf8')
    const compressed = deflateRawSync(raw)
    const crc = checksum(raw)

    const localHeader = Buffer.alloc(30 + nameBytes.length)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0x0800, 6)
    localHeader.writeUInt16LE(8, 8)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(raw.length, 22)
    localHeader.writeUInt16LE(nameBytes.length, 26)
    nameBytes.copy(localHeader, 30)
    local.push(localHeader, compressed)

    const centralHeader = Buffer.alloc(46 + nameBytes.length)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(0x0314, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(8, 10)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(raw.length, 24)
    centralHeader.writeUInt16LE(nameBytes.length, 28)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)
    nameBytes.copy(centralHeader, 46)
    central.push(centralHeader)
    offset += localHeader.length + compressed.length
  }

  const centralBytes = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBytes.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, centralBytes, eocd])
}

test('extracts only a skill manifest and linked Markdown references from ZIP', () => {
  const archive = makeZip([
    ['bundle/SKILL.md', '---\nname: zip-skill\ndescription: Imported skill.\nversion: 1.0.0\n---\nUse carefully.'],
    ['bundle/references/guide.md', 'Reference document.']
  ])
  const files = extractSkillArchive(archive)
  assert.deepEqual(Object.keys(files).sort(), ['SKILL.md', 'references/guide.md'])
  assert.match(files['SKILL.md'], /zip-skill/)
  assert.equal(files['references/guide.md'], 'Reference document.')
})

test('rejects path traversal and executable files in ZIP', () => {
  const traversal = makeZip([['../SKILL.md', 'bad']])
  assert.throws(() => extractSkillArchive(traversal), /caminho absoluto|traversal/)

  const executable = makeZip([
    ['SKILL.md', '---\nname: safe-skill\ndescription: Safe.\n---'],
    ['install.sh', 'echo unsafe']
  ])
  assert.throws(() => extractSkillArchive(executable), /só pode conter/)
})

test('rejects corrupt archives and excessive compression ratios', () => {
  assert.throws(() => extractSkillArchive(Buffer.from('not a zip')), /ZIP/)
  const bomb = makeZip([
    ['SKILL.md', 'A'.repeat(20000)]
  ])
  assert.throws(() => extractSkillArchive(bomb), /compressão/)
})
