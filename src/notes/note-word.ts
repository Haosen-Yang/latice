import { strToU8, zipSync, type Zippable } from 'fflate'
import { parseFormula, type Formula, type Table } from './study-blocks'
import { runs, waitFrame, decodeImage, imageBox, type PrintPart, type ParagraphStyle } from './note-document'

const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const schema = 'http://schemas.openxmlformats.org/'
const xml = (s: string) =>
  s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const bodyWidth = 9826
const bodyHeight = 14840
function math(node: Formula): string {
  switch (node.type) {
    case 'text':
      return '<m:r><m:t xml:space="preserve">' + xml(node.value) + '</m:t></m:r>'
    case 'row':
      return node.items.map(math).join('')
    case 'root':
      return (
        '<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>' + math(node.body) + '</m:e></m:rad>'
      )
    case 'frac':
      return '<m:f><m:num>' + math(node.num) + '</m:num><m:den>' + math(node.den) + '</m:den></m:f>'
    case 'scripts': {
      const tag = node.sub && node.sup ? 'sSubSup' : node.sub ? 'sSub' : 'sSup'
      return (
        '<m:' +
        tag +
        '><m:e>' +
        math(node.base) +
        '</m:e>' +
        (node.sub ? '<m:sub>' + math(node.sub) + '</m:sub>' : '') +
        (node.sup ? '<m:sup>' + math(node.sup) + '</m:sup>' : '') +
        '</m:' +
        tag +
        '>'
      )
    }
  }
}
function paragraph(text: string, style: ParagraphStyle, plain = false, align = 'left', cell = false) {
  const heading = style === 'heading' || style === 'title'
  const muted = style === 'meta' || style === 'quote'
  const size = style === 'title' ? 38 : style === 'heading' ? 29 : style === 'meta' ? 19 : cell ? 21 : 23
  let out = '<w:p><w:pPr>' + (heading ? '<w:keepNext/>' : '')
  if (style === 'quote')
    out += '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="B8C3CD"/></w:pBdr>'
  out +=
    '<w:spacing w:before="' +
    (cell ? 66 : heading ? 224 : 18) +
    '" w:after="' +
    (cell ? 66 : 120) +
    '" w:line="300" w:lineRule="auto"/>'
  if (style === 'quote') out += '<w:ind w:left="280"/>'
  out += '<w:jc w:val="' + (style === 'math' ? 'center' : align) + '"/>'
  if (heading && !cell) out += '<w:outlineLvl w:val="' + (style === 'title' ? 0 : 1) + '"/>'
  out += '</w:pPr>'
  for (const run of runs(text, plain)) {
    const tag = run.style
    if (tag === 'math') {
      out += '<m:oMath>' + math(parseFormula(run.text)) + '</m:oMath>'
      continue
    }
    const face = tag === '`' || style === 'code' ? 'Consolas' : 'Calibri'
    out +=
      '<w:r><w:rPr><w:rFonts w:ascii="' + face + '" w:hAnsi="' + face + '" w:eastAsia="Microsoft YaHei"/>'
    if (heading || tag.startsWith('**')) out += '<w:b/>'
    if (tag === '*' || tag === '***') out += '<w:i/>'
    if (tag === '~~') out += '<w:strike/>'
    out += '<w:color w:val="' + (muted ? '52616F' : '20252A') + '"/><w:sz w:val="' + size + '"/>'
    if (tag === '==') out += '<w:highlight w:val="yellow"/>'
    if (tag === '++') out += '<w:u w:val="single"/>'
    out += '</w:rPr><w:t xml:space="preserve">' + xml(run.text) + '</w:t></w:r>'
  }
  return out + '</w:p>'
}
function table(data: Table) {
  const n = data.align.length,
    w = Math.floor(bodyWidth / n)
  if (n > 63) throw Error('Word 表格最多支持 63 列。请拆分后重试。')
  const lines = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((side) => '<w:' + side + ' w:val="single" w:sz="5" w:color="CBD2D9"/>')
    .join('')
  const grid = ('<w:gridCol w:w="' + w + '"/>').repeat(n)
  return (
    '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' +
    lines +
    '</w:tblBorders></w:tblPr><w:tblGrid>' +
    grid +
    '</w:tblGrid>' +
    data.rows
      .map(
        (row, i) =>
          '<w:tr>' +
          (i ? '' : '<w:trPr><w:tblHeader/></w:trPr>') +
          row
            .map(
              (value, j) =>
                '<w:tc><w:tcPr><w:tcW w:w="' +
                w +
                '" w:type="dxa"/>' +
                (i ? '' : '<w:shd w:val="clear" w:fill="EDF1F4"/>') +
                '</w:tcPr>' +
                paragraph(value, i ? 'body' : 'heading', false, data.align[j], true) +
                '</w:tc>',
            )
            .join('') +
          '</w:tr>',
      )
      .join('') +
    '</w:tbl><w:p/>'
  )
}
function drawing(id: number, description: string, width: number, height: number) {
  const size = ' cx="' + Math.round(width * 635) + '" cy="' + Math.round(height * 635) + '"'
  const name = xml(description)
  return (
    '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent' +
    size +
    '/>' +
    '<wp:docPr id="' +
    id +
    '" name="' +
    name +
    '"/><a:graphic><a:graphicData uri="' +
    schema +
    'drawingml/2006/picture">' +
    '<pic:pic><pic:nvPicPr><pic:cNvPr id="' +
    id +
    '" name="' +
    name +
    '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rId' +
    id +
    '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext' +
    size +
    '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  )
}
const links = (body: string) =>
  strToU8(
    header + '<Relationships xmlns="' + schema + 'package/2006/relationships">' + body + '</Relationships>',
  )
const link = (id: number, kind: string, target: string) =>
  '<Relationship Id="rId' + id + '" Type="' + office + '/' + kind + '" Target="' + target + '"/>'
export async function wordBytes(parts: AsyncIterable<PrintPart> | Iterable<PrintPart>) {
  const files: Zippable = {}
  const body: string[] = []
  const rels: string[] = []
  let bytes = 0,
    last = performance.now()
  for await (const part of parts) {
    if (part.kind === 'table') body.push(table(part.data))
    else if (part.kind === 'text') body.push(paragraph(part.text, part.style, part.plain))
    else {
      const id = rels.length + 1
      const filename = 'media/image' + id + (part.src.startsWith('data:image/png;') ? '.png' : '.jpeg')
      bytes += part.src.length * 0.75
      if (bytes > 72 * 1024 * 1024) throw Error('图片过多，请分批导出。')
      const image = await decodeImage(part.src)
      const { width, height } = imageBox(image, part.size, bodyWidth, bodyHeight - 580)
      const data = atob(part.src.slice(part.src.indexOf(',') + 1))
      const array = new Uint8Array(data.length)
      for (let i = 0; i < data.length; i++) array[i] = data.charCodeAt(i)
      files['word/' + filename] = [array, { level: 0 }]
      body.push(drawing(id, part.alt, width, height))
      rels.push(link(id, 'image', filename))
      image.src = ''
    }
    if (performance.now() - last > 18) {
      await waitFrame()
      last = performance.now()
    }
  }
  const contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
  files['[Content_Types].xml'] = strToU8(
    header +
      '<Types xmlns="' +
      schema +
      'package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="' +
      contentType +
      '"/></Types>',
  )
  files['_rels/.rels'] = links(link(1, 'officeDocument', 'word/document.xml'))
  files['word/_rels/document.xml.rels'] = links(rels.join(''))
  files['word/document.xml'] = strToU8(
    header +
      '<w:document xmlns:w="' +
      schema +
      'wordprocessingml/2006/main" xmlns:m="' +
      schema +
      'officeDocument/2006/math" xmlns:r="' +
      office +
      '" xmlns:wp="' +
      schema +
      'drawingml/2006/wordprocessingDrawing" xmlns:a="' +
      schema +
      'drawingml/2006/main" xmlns:pic="' +
      schema +
      'drawingml/2006/picture">' +
      '<w:body>' +
      body.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16840"/><w:pgMar w:top="1000" w:right="1040" w:bottom="1000" w:left="1040" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>',
  )
  return zipSync(files, { level: 5 })
}
