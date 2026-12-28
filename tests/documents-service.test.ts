import test from 'node:test'
import assert from 'node:assert/strict'
import { inflateRawSync } from 'node:zlib'
import { createDocument } from '../src/documents/service.js'

function zipEntry(buffer: Buffer, wanted: string): string {
  let offset = 0
  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8)
    const compressedSize = buffer.readUInt32LE(offset + 18)
    const nameLength = buffer.readUInt16LE(offset + 26)
    const extraLength = buffer.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = buffer.toString('utf8', nameStart, nameStart + nameLength)
    const dataStart = nameStart + nameLength + extraLength
    const data = buffer.subarray(dataStart, dataStart + compressedSize)
    if (name === wanted) {
      return (method === 8 ? inflateRawSync(data) : data).toString('utf8')
    }
    offset = dataStart + compressedSize
  }
  throw new Error('ZIP entry not found: ' + wanted)
}

test('creates a valid PDF with title and content', () => {
  const result = createDocument('Relatório', 'Primeira linha\nSegunda linha', 'pdf')
  const bytes = Buffer.from(result.base64, 'base64')
  assert.equal(result.mimeType, 'application/pdf')
  assert.equal(result.filename, 'relatorio.pdf')
  assert.equal(bytes.subarray(0, 8).toString('latin1'), '%PDF-1.4')
  assert.ok(bytes.toString('latin1').includes('Primeira linha'))
  assert.equal(result.bytes, bytes.length)
})

test('creates a DOCX package with escaped document content', () => {
  const result = createDocument('Proposta', 'Texto <seguro> & revisado', 'docx')
  const bytes = Buffer.from(result.base64, 'base64')
  assert.equal(bytes.readUInt32LE(0), 0x04034b50)
  const document = zipEntry(bytes, 'word/document.xml')
  assert.ok(document.includes('Texto &lt;seguro&gt; &amp; revisado'))
})

test('creates a multi-slide PPTX package with slide relationships', () => {
  const result = createDocument('Apresentação', 'Visão geral\nResumo\n---\nResultados\nIndicadores', 'pptx')
  const bytes = Buffer.from(result.base64, 'base64')
  const presentation = zipEntry(bytes, 'ppt/presentation.xml')
  const firstSlide = zipEntry(bytes, 'ppt/slides/slide1.xml')
  const secondSlide = zipEntry(bytes, 'ppt/slides/slide2.xml')
  assert.ok(presentation.includes('rId2'))
  assert.ok(firstSlide.includes('Visão geral'))
  assert.ok(secondSlide.includes('Resultados'))
})

test('creates an XLSX worksheet from tab-separated rows', () => {
  const result = createDocument('Dados/relatorio', 'Nome\tValor\nItem A\t10', 'xlsx')
  const bytes = Buffer.from(result.base64, 'base64')
  const sheet = zipEntry(bytes, 'xl/worksheets/sheet1.xml')
  assert.ok(sheet.includes('Item A'))
  assert.ok(sheet.includes('<c r="B2"><v>10</v></c>'))
  assert.ok(sheet.includes('r="B2"'))
  const workbook = zipEntry(bytes, 'xl/workbook.xml')
  assert.ok(workbook.includes('name="Dados relatorio"'))
})

test('document generation rejects unknown formats and excessive content', () => {
  assert.throws(() => createDocument('Teste', 'Conteúdo', 'html'), /Formato inválido/)
  assert.throws(() => createDocument('', 'Conteúdo', 'pdf'), /título/)
  assert.throws(() => createDocument('Teste', 'x'.repeat(50001), 'pdf'), /50.000/)
})
