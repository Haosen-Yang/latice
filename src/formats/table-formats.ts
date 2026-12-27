import { all, first, xml } from './common'

// CSV exported by a localized spreadsheet may use semicolons, tabs or
// pipes. Only infer a separator from repeated, quote-aware row widths.
export function separatorOf(text: string) {
  const symbols = [',', ';', '\t', '|']
  const widths: number[][] = []
  let current = [0, 0, 0, 0],
    quote = false,
    seen = false
  for (let i = 0; i < Math.min(text.length, 32768) && widths.length < 12; i++) {
    const c = text[i]
    if (c === '"') {
      if (quote && text[i + 1] === '"') i++
      else quote = !quote
      seen = true
    } else if (!quote && (c === '\r' || c === '\n')) {
      if (seen) widths.push(current)
      current = [0, 0, 0, 0]
      seen = false
    } else if (!quote) {
      const k = symbols.indexOf(c)
      if (k !== -1) current[k]++
      seen = true
    }
  }
  if (seen && text.length <= 32768 && widths.length < 12) widths.push(current)
  if (widths.length < 2) return ','
  let best = 0,
    result = ','
  symbols.forEach((symbol, i) => {
    const cols = widths[0][i]
    if (!cols) return
    const consistent = widths.filter((row) => row[i] === cols).length
    if (consistent < widths.length * 0.75) return
    const score = consistent * 100 + Math.min(cols, 32)
    if (score > best) {
      best = score
      result = symbol
    }
  })
  return result
}
type NumberStyle =
  | { kind: 'percent'; digits: number }
  | { kind: 'date'; day: boolean; time: boolean; seconds: boolean; elapsed: boolean }

function numberStyle(id: number, mask: string): NumberStyle | undefined {
  if (id === 9 || id === 10) return { kind: 'percent', digits: id === 9 ? 0 : 2 }
  if (id >= 14 && id <= 22)
    return {
      kind: 'date',
      day: id <= 17 || id === 22,
      time: id >= 18,
      seconds: id === 19 || id === 21,
      elapsed: false,
    }
  if (id === 45 || id === 46)
    return { kind: 'date', day: false, time: true, seconds: true, elapsed: id === 46 }
  // Unsupported currencies, scales, scientific notation and other masks
  // retain the unmodified cached value. No formula or format code executes.
  const clean = mask
    .slice(0, 256)
    .split(';')[0]
    .replace(/"[^"]*"|\\./g, '')
    .trim()
    .toLowerCase()
  const percent = /^0(?:\.(0{1,8}))?\s*%$/.exec(clean)
  if (percent) return { kind: 'percent', digits: percent[1]?.length || 0 }
  const day = /y+|d+/.test(clean),
    time = /h+|s+/.test(clean)
  if ((day || time) && !/[^ydmhs :\-/.年月日时分秒\[\]]/.test(clean))
    return { kind: 'date', day, time, seconds: clean.includes('s'), elapsed: clean.includes('[h]') }
}
const pad = (n: number) => String(n).padStart(2, '0')
export function numericCells(data: Uint8Array | undefined, book: Document) {
  const use1904 = /^(?:1|true)$/i.test(first(book, 'workbookPr')?.getAttribute('date1904') || '')
  const formats: (NumberStyle | undefined)[] = []
  if (data) {
    const styles = xml(data, 'xl/styles.xml')
    const custom = new Map(
      all(styles, 'numFmt').map((f) => [
        Number(f.getAttribute('numFmtId')),
        f.getAttribute('formatCode') || '',
      ]),
    )
    const cells = first(styles, 'cellXfs')
    if (cells)
      for (const xf of all(cells, 'xf')) {
        const id = Number(xf.getAttribute('numFmtId'))
        formats.push(numberStyle(id, custom.get(id) || ''))
      }
  }
  return (raw: string, index: number) => {
    const style = formats[index]
    if (!style) return raw
    const n = Number(raw)
    if (!Number.isFinite(n)) return raw
    if (style.kind === 'percent') return Math.abs(n) < 1e15 ? (100 * n).toFixed(style.digits) + '%' : raw
    if (n < 0 || n > 2958465) return raw
    const seconds = style.time ? Math.round(n * 86400) : Math.floor(n) * 86400
    const days = Math.floor(seconds / 86400)
    const parts = []
    if (style.day) {
      // Excel's historical 1900 system contains an extra February 29.
      const epoch = use1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31)
      const date = new Date(epoch + (days - (days > 60 && !use1904 ? 1 : 0)) * 86400000)
      parts.push(!use1904 && days === 60 ? '1900-02-29' : date.toISOString().slice(0, 10))
    }
    if (style.time) {
      const hours = Math.floor(seconds / 3600)
      parts.push(
        pad(style.elapsed ? hours : hours % 24) +
          ':' +
          pad(Math.floor(seconds / 60) % 60) +
          (style.seconds ? ':' + pad(seconds % 60) : ''),
      )
    }
    return parts.join(' ')
  }
}
