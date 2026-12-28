import { createZip } from './zip.js'

export type DocumentFormat = 'pdf' | 'docx' | 'pptx' | 'xlsx'

export interface CreatedDocument {
  filename: string
  mimeType: string
  base64: string
  bytes: number
  format: DocumentFormat
}

const MIME_TYPES: Record<DocumentFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}
const MAX_CONTENT_LENGTH = 50000
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024

function xml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function slug(value: string): string {
  const result = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 48)
  return result || 'documento-vivant'
}

function validate(title: unknown, content: unknown, format: unknown): asserts title is string {
  if (typeof title !== 'string' || !title.trim() || title.length > 160) {
    throw new Error('Informe um título entre 1 e 160 caracteres.')
  }
  if (typeof content !== 'string' || !content.trim() || content.length > MAX_CONTENT_LENGTH) {
    throw new Error('Informe conteúdo entre 1 e 50.000 caracteres.')
  }
  if (!['pdf', 'docx', 'pptx', 'xlsx'].includes(String(format))) {
    throw new Error('Formato inválido. Use PDF, DOCX, PPTX ou XLSX.')
  }
}

function makePdf(title: string, content: string): Buffer {
  const lines: string[] = []
  for (const raw of [title, '', ...content.split(/\r?\n/)]) {
    const line = raw.replace(/[^\u0000-\u00ff]/g, '?')
    if (!line) { lines.push(''); continue }
    for (let i = 0; i < line.length; i += 88) lines.push(line.slice(i, i + 88))
  }
  const pages: string[][] = []
  for (let i = 0; i < lines.length; i += 48) pages.push(lines.slice(i, i + 48))
  const objects: Buffer[] = []
  const add = (value: string | Buffer) => objects.push(Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1'))
  const pageIds = pages.map((_, index) => 4 + index * 2)
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  pages.forEach((page, index) => {
    const pageId = 4 + index * 2
    const contentId = pageId + 1
    const stream = Buffer.from(
      'BT /F1 10 Tf 48 790 Td 14 TL\n' +
      page.map(line => `(${line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')}) Tj T*\n`).join('') +
      'ET',
      'latin1'
    )
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`)
    add(Buffer.concat([
      Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, 'latin1'),
      stream,
      Buffer.from('\nendstream', 'latin1')
    ]))
  })
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
  const offsets = [0]
  let offset = parts[0].length
  objects.forEach((object, index) => {
    offsets.push(offset)
    const head = Buffer.from(`${index + 1} 0 obj\n`, 'latin1')
    const tail = Buffer.from('\nendobj\n', 'latin1')
    parts.push(head, object, tail)
    offset += head.length + object.length + tail.length
  })
  const xrefOffset = offset
  const xref = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map(value => `${String(value).padStart(10, '0')} 00000 n \n`)
  ].join('')
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  parts.push(Buffer.from(xref + trailer, 'latin1'))
  return Buffer.concat(parts)
}

function makeDocx(title: string, content: string): Buffer {
  const paragraphs = [title, ...content.split(/\r?\n/)].map((line, index) =>
    `<w:p><w:r><w:rPr>${index === 0 ? '<w:b/><w:sz w:val="32"/>' : ''}</w:rPr><w:t xml:space="preserve">${xml(line)}</w:t></w:r></w:p>`
  ).join('')
  return createZip([
    { path: '[Content_Types].xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { path: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { path: 'word/document.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>` }
  ])
}

function slideXml(title: string, body: string): string {
  const shape = (id: number, name: string, text: string, y: number, height: number, size: number, bold: boolean) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="${y}"/><a:ext cx="8229600" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="${size}"${bold ? ' b="1"' : ''}/><a:t xml:space="preserve">${xml(text)}</a:t></a:r><a:endParaRPr lang="pt-BR"/></a:p></p:txBody></p:sp>`
  const bodyParagraphs = body.split(/\r?\n/).slice(0, 24).map(line =>
    `<a:p><a:r><a:rPr lang="pt-BR" sz="1800"/><a:t xml:space="preserve">${xml(line)}</a:t></a:r><a:endParaRPr lang="pt-BR"/></a:p>`
  ).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shape(2, 'Slide title', title, 457200, 900000, 2800, true)}<p:sp><p:nvSpPr><p:cNvPr id="3" name="Slide body"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="1600000"/><a:ext cx="8229600" cy="4300000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${bodyParagraphs}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
}

function makePptx(title: string, content: string): Buffer {
  const chunks = content.split(/\n\s*---\s*\n/).slice(0, 20)
  const slides = chunks.map((chunk, index) => {
    const lines = chunk.split(/\r?\n/)
    return { title: lines[0]?.trim() || (index === 0 ? title : `Slide ${index + 1}`), body: lines.slice(1).join('\n') || (index === 0 ? content : '') }
  })
  const overrides = slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')
  const presentationIds = slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')
  const presentationRels = slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('')
  const entries = [
    { path: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${overrides}</Types>` },
    { path: '_rels/.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>' },
    { path: 'ppt/presentation.xml', content: `<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst><p:sldIdLst>${presentationIds}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>` },
    { path: 'ppt/_rels/presentation.xml.rels', content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${presentationRels}</Relationships>` },
    { path: 'ppt/slideMasters/slideMaster1.xml', content: '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>' },
    { path: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>' },
    { path: 'ppt/slideLayouts/slideLayout1.xml', content: '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>' },
    { path: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>' },
    { path: 'ppt/theme/theme1.xml', content: '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="VIVANT"><a:themeElements><a:clrScheme name="VIVANT"><a:dk1><a:srgbClr val="101418"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="24303A"/></a:dk2><a:lt2><a:srgbClr val="F3F5F6"/></a:lt2><a:accent1><a:srgbClr val="247D89"/></a:accent1><a:accent2><a:srgbClr val="5B7180"/></a:accent2><a:accent3><a:srgbClr val="9CAEB8"/></a:accent3><a:accent4><a:srgbClr val="D5E0E5"/></a:accent4><a:accent5><a:srgbClr val="497C83"/></a:accent5><a:accent6><a:srgbClr val="A9B9C0"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="VIVANT"><a:majorFont><a:latin typeface="Aptos Display"/></a:majorFont><a:minorFont><a:latin typeface="Aptos"/></a:minorFont></a:fontScheme><a:fmtScheme name="VIVANT"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme></a:themeElements></a:theme>' }
  ]
  slides.forEach((slide, index) => {
    entries.push(
      { path: `ppt/slides/slide${index + 1}.xml`, content: slideXml(slide.title, slide.body) },
      { path: `ppt/slides/_rels/slide${index + 1}.xml.rels`, content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>' }
    )
  })
  return createZip(entries)
}

function makeXlsx(title: string, content: string): Buffer {
  const rows = content.split(/\r?\n/).slice(0, 1000).map(line => line.split('\t').slice(0, 26))
  const col = (index: number) => {
    let value = index + 1
    let result = ''
    while (value) {
      const remainder = (value - 1) % 26
      result = String.fromCharCode(65 + remainder) + result
      value = Math.floor((value - 1) / 26)
    }
    return result
  }
  const sheetRows = rows.map((row, r) =>
    '<row r="' + (r + 1) + '">' + row.map((cell, c) => {
      const ref = col(c) + (r + 1)
      const numeric = Number(cell)
      if (cell.trim() !== '' && Number.isFinite(numeric) &&
          String(numeric) === cell && !(cell.length > 1 && cell.startsWith('0'))) {
        return '<c r="' + ref + '"><v>' + cell + '</v></c>'
      }
      return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' +
        xml(cell) + '</t></is></c>'
    }).join('') + '</row>'
  ).join('')
  const sheetName = title.replaceAll('/', ' ')
    .replaceAll(String.fromCharCode(92), ' ')
    .replaceAll('?', ' ').replaceAll('*', ' ')
    .replaceAll('[', ' ').replaceAll(']', ' ')
    .replaceAll(':', ' ').trim().slice(0, 31) || 'Dados'
  return createZip([
    { path: '[Content_Types].xml', content: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
    { path: '_rels/.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { path: 'xl/workbook.xml', content: `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { path: 'xl/_rels/workbook.xml.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { path: 'xl/worksheets/sheet1.xml', content: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>` }
  ])
}

export function createDocument(
  title: unknown,
  content: unknown,
  format: unknown
): CreatedDocument {
  validate(title, content, format)
  const safeTitle = title.trim()
  const text = content as string
  const kind = format as DocumentFormat
  let bytes: Buffer
  if (kind === 'pdf') bytes = makePdf(safeTitle, text)
  else if (kind === 'docx') bytes = makeDocx(safeTitle, text)
  else if (kind === 'pptx') bytes = makePptx(safeTitle, text)
  else bytes = makeXlsx(safeTitle, text)
  if (!bytes.length || bytes.length > MAX_OUTPUT_BYTES) {
    throw new Error('O arquivo gerado excede o limite de 10 MB.')
  }
  return {
    filename: `${slug(safeTitle)}.${kind}`,
    mimeType: MIME_TYPES[kind],
    base64: bytes.toString('base64'),
    bytes: bytes.length,
    format: kind
  }
}
