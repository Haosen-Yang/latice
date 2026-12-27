import { decodePlain } from './text-codec'
import { numericCells, separatorOf } from './table-formats'
import {
  all,
  first,
  content,
  escapeText,
  localAttr,
  readArchive,
  resolvePath,
  xml,
  type Chapter,
  type ParsedDocument,
} from './common'
type Row = { index: number; cells: string[] }
const maxCols = 512,
  maxCells = 300000
const huge = () => new Error('表格过大。请把数据拆成不超过 512 列、30 万个单元格的文件再导入。')
function letters(index: number) {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}
function column(ref: string) {
  let n = 0
  for (const ch of ref.toUpperCase().match(/^[A-Z]+/)?.[0] || '') n = n * 26 + ch.charCodeAt(0) - 64
  return n - 1
}
// Split long tables into navigable chapters while keeping the original row numbers.
function render(rows: Row[], name: string, chapters: Chapter[], budget: { remaining: number }) {
  if (!rows.length) return
  const width = rows.reduce((m, r) => Math.max(m, r.cells.length), 0)
  if (!width) return
  budget.remaining -= width * rows.length
  if (budget.remaining < 0 || width > maxCols) throw huge()
  const heads = Array.from({ length: width }, (_, i) => '<th scope="col">' + letters(i) + '</th>').join('')
  const pageSize = Math.min(250, Math.floor(10000 / width))
  for (let offset = 0; offset < rows.length; offset += pageSize) {
    const page = rows.slice(offset, offset + pageSize)
    const title =
      rows.length > pageSize ? name + ' · ' + page[0].index + '–' + page.at(-1)!.index + ' 行' : name
    const body = page
      .map((row) => {
        const columns = Array.from(
          { length: width },
          (_, i) => '<td>' + escapeText(row.cells[i] || '') + '</td>',
        ).join('\t')
        return '<tr><th scope="row">' + row.index + '</th>\t' + columns + '</tr>'
      })
      .join('\n')
    chapters.push({
      title,
      html:
        '<table class="data-sheet"><thead><tr><th></th>' +
        heads +
        '</tr></thead><tbody>' +
        body +
        '</tbody></table>',
    })
  }
}
function delimited(text: string, delimiter: string) {
  const rows: Row[] = []
  let cells: string[] = [],
    value = '',
    inQuotes = false,
    total = 0
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          value += '"'
          i++
        } else inQuotes = false
      } else if (ch === undefined) throw Error('表格中的引号没有成对，请检查原文件。')
      else value += ch
    } else if (ch === '"' && !value) inQuotes = true
    else if (ch === delimiter || ch === '\n' || ch === '\r' || ch === undefined) {
      if (ch === undefined && !value && !cells.length) break
      if (++total > maxCells || cells.length === maxCols) throw huge()
      cells.push(value)
      value = ''
      if (ch === delimiter) continue
      if (ch === '\r' && text[i + 1] === '\n') i++
      rows.push({ index: rows.length + 1, cells })
      cells = []
    } else value += ch
  }
  return rows
}
function richText(el: Element) {
  return all(el, 't')
    .filter((node) => node.parentElement?.localName !== 'rPh')
    .map((node) => node.textContent)
    .join('')
}
function spreadsheet(bytes: Uint8Array, chapters: Chapter[], budget: { remaining: number }) {
  const files = readArchive(
    bytes,
    (path) => path.startsWith('xl/') && (/\.xml$/i.test(path) || path === 'xl/_rels/workbook.xml.rels'),
  )
  const book = xml(files['xl/workbook.xml'], '工作簿')
  const links = xml(files['xl/_rels/workbook.xml.rels'], '工作表索引')
  const paths = new Map(
    all(links, 'Relationship')
      .filter((r) => r.getAttribute('TargetMode') !== 'External')
      .map((r) => [r.getAttribute('Id'), resolvePath('xl/workbook.xml', r.getAttribute('Target') || '')]),
  )
  const format = numericCells(files['xl/styles.xml'], book)
  const data = files['xl/sharedStrings.xml']
  const shared = data ? all(xml(data, '共享文本'), 'si').map(richText) : []
  for (const sheet of all(book, 'sheet')) {
    if (['hidden', 'veryHidden'].includes(sheet.getAttribute('state') || '')) continue
    const path = paths.get(localAttr(sheet, 'id'))
    if (!path || !path.startsWith('xl/worksheets/')) continue
    const source = xml(files[path], path)
    const rows: Row[] = []
    let prev = 0,
      used = 0
    for (const row of all(source, 'row')) {
      const index = Number(row.getAttribute('r')) || prev + 1
      prev = index
      const cells: string[] = []
      let pos = 0
      for (const c of all(row, 'c')) {
        const ref = c.getAttribute('r')
        const i = ref ? column(ref) : pos
        pos = i + 1
        const raw = content(first(c, 'v'))
        const kind = c.getAttribute('t')
        // No formula evaluation or external references; show cached values when available.
        const value =
          kind === 'inlineStr'
            ? richText(c)
            : raw === ''
              ? first(c, 'f')
                ? '（未缓存）'
                : ''
              : kind === 's'
                ? shared[Number(raw)] || ''
                : kind === 'b'
                  ? raw === '1'
                    ? 'TRUE'
                    : 'FALSE'
                  : !kind || kind === 'n'
                    ? format(raw, Number(c.getAttribute('s')))
                    : raw
        if (!value || i < 0) continue
        if (i >= maxCols) throw huge()
        cells[i] = value
      }
      used += cells.length
      if (used > budget.remaining) throw huge()
      if (cells.length) rows.push({ index, cells })
    }
    render(rows, sheet.getAttribute('name') || '工作表', chapters, budget)
  }
}
export function parseTable(bytes: Uint8Array, title: string, format: 'xlsx' | 'csv' | 'tsv'): ParsedDocument {
  const chapters: Chapter[] = [],
    budget = { remaining: maxCells }
  if (format === 'xlsx') spreadsheet(bytes, chapters, budget)
  else {
    const text = decodePlain(bytes)
    const separator = format === 'tsv' ? '\t' : /^sep=([,;\t|])\r?\n/i.exec(text)?.[1] || separatorOf(text)
    const rows = delimited(format === 'csv' ? text.replace(/^sep=[,;\t|]\r?\n/i, '') : text, separator)
    render(rows, title, chapters, budget)
  }
  if (!chapters.length) throw Error('没有可显示的工作表或数据。')
  return {
    title,
    chapters,
    layout: 'flow',
    warnings:
      format === 'xlsx' ? ['仅读取可见工作表，公式使用已缓存的值。日期与百分比按常见格式显示。'] : undefined,
  }
}
