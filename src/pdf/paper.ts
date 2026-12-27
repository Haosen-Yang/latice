import type { PdfBook } from './index'

export type Kind = 'figure' | 'table' | 'reference' | 'doi'
export type Entry = { kind: Kind; code: string; title: string; page: number }
export type Index = {
  entries: Entry[]
  next: number
  skipped: number
  empty: number
  references: boolean
  corrections: Map<number, string>
}
const heading =
  /^(?:第?[0-9一二三四五六七八九十.、\s]*)(?:参考文献|參考文獻|引用文献|参考资料|參考資料|references|bibliography|works cited|literature cited)[:：\s]*$/i
const other = /^(?:appendix|acknowledg(?:e)?ments?|附录|致谢|致謝)\s*(?:[A-Z0-9]+|[一二三四五六七八九十]+)?$/i
const doi = /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]{2,160}/gi
const id = String.raw`([0-9]{1,4}(?:[-.–]\d{1,4}){0,3}[a-z]?|[一二三四五六七八九十百〇零]{1,6}|[IVX]{1,6})`
const tag = String.raw`(?:\b(fig(?:ure)?s?\.?|tables?)|([图圖表]))\s*` + id + String.raw`(?![a-z0-9])`
const caption = new RegExp('^' + tag + '(?:\\s*[:.、．：–—-]?\\s*)(.*)$', 'i')
const mention = new RegExp(tag, 'ig')
const citation = /[\[【［]\s*([0-9]{1,4}(?:\s*[,，、;；–—-]\s*[0-9]{1,4}){0,14})\s*[\]】］]/g

function code(kind: Kind, value: string) {
  return kind + ':' + value.toLowerCase().replace(/[–—]/g, '-')
}
function figure(m: RegExpMatchArray) {
  const kind: Kind = m[2] === '表' || /^table/i.test(m[1]) ? 'table' : 'figure'
  return { kind, code: code(kind, m[3]) }
}

// Look only for numbered pointers in the user's selected page. Keep the
// exact spelling and positions for selection, copying and return navigation.
export function pointers(text: string) {
  const hits: { at: number; text: string; codes: string[] }[] = []
  for (const m of text.matchAll(citation)) {
    const codes = []
    for (const part of m[1].split(/[,，、;；]\s*/)) {
      const [a, b] = part.split(/[–—-]/).map(Number)
      if (a < 1) continue
      codes.push(code('reference', String(a)))
      if (b > a && b - a <= 60) for (let n = a + 1; n <= b; n++) codes.push(code('reference', String(n)))
    }
    if (codes.length) hits.push({ at: m.index!, text: m[0], codes })
  }
  for (const m of text.matchAll(mention)) hits.push({ at: m.index!, text: m[0], codes: [figure(m).code] })
  return hits.sort((a, b) => a.at - b.at)
}

export function paperPage(body: string, page: number, references = false) {
  const entries: Entry[] = []
  const seen = new Set<string>()
  function add(kind: Kind, key: string, title: string) {
    if (!key || seen.has(key)) return
    seen.add(key)
    entries.push({ kind, code: key, title: title.trim().slice(0, 260), page })
  }
  const lines = body
    .normalize('NFKC')
    .split(/[\n\r]+/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
  let current: Entry | undefined
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (heading.test(line)) {
      references = true
      current = undefined
      continue
    }
    if (other.test(line)) {
      references = false
      current = undefined
      continue
    }
    for (const match of line.matchAll(doi)) {
      let value = match[0].replace(/[.,;:]+$/, '')
      if (value.endsWith(')') && !value.includes('(')) value = value.slice(0, -1)
      add('doi', code('doi', value), value)
    }
    const label = line.match(caption)
    if (
      label &&
      !/^(?:显示|表明|中|所示|可知|illustrates\b|shows\b|presents\b|indicates\b)/i.test(label[4])
    ) {
      const target = figure(label)
      add(target.kind, target.code, label[4] ? line : line + ' ' + (lines[i + 1] || ''))
      current = undefined
      continue
    }
    const ref = line.match(/^(?:\[\s*(\d{1,4})\s*\]|【(\d{1,4})】|(\d{1,4})[.)、]\s+)\s*(.*)$/)
    if (
      ref &&
      (references ||
        (/(?:\b(?:1[89]|20)\d{2}\b|[12]\d{3}年|\[[JMDCR]\]|doi:)/i.test(ref[4]) && ref[4].length >= 8))
    ) {
      const marker = ref[1] || ref[2] || ref[3]
      const key = code('reference', String(+marker))
      add('reference', key, '[' + marker + '] ' + ref[4])
      current = entries.at(-1)
    } else if (references && /^[\p{L}][^,，]{0,48}[,，].{1,85}\((?:1[89]|20)\d{2}[a-z]?\)/u.test(line)) {
      add('reference', 'author:' + i, line)
      current = entries.at(-1)
    } else if (current?.kind === 'reference' && current.title.length < 220 && !/^\d+$/.test(line) && !ref) {
      current.title = (current.title + ' ' + line).slice(0, 260)
    }
    if (entries.length >= 300) break
  }
  return { entries, references }
}

export const maxEntries = 3000
const cache = new WeakMap<PdfBook, Index>()
export function paperIndex(book: PdfBook) {
  let data = cache.get(book)
  if (
    !data ||
    data.corrections.size !== (book.corrections?.size || 0) ||
    [...data.corrections].some(([n, s]) => book.corrections?.get(n) !== s)
  ) {
    data = {
      entries: [],
      next: 0,
      skipped: 0,
      empty: 0,
      references: false,
      corrections: new Map(book.corrections),
    }
    cache.set(book, data)
  }
  return data
}

export async function scanPaper(book: PdfBook, data: Index, signal: AbortSignal, paint: () => void) {
  let last = performance.now()
  while (data.next < book.count && data.entries.length < maxEntries && !signal.aborted) {
    const page = data.next
    try {
      const text = await (book.readingText?.(page) ?? book.text(page))
      if (signal.aborted) return
      if (!text.trim()) data.empty++
      else {
        const parsed = paperPage(text, page, data.references)
        data.references = parsed.references
        data.entries.push(...parsed.entries.slice(0, maxEntries - data.entries.length))
      }
    } catch {
      if (signal.aborted) return
      data.skipped++
    }
    data.next++
    if (performance.now() - last >= 80 || page === 0) {
      paint()
      await new Promise((done) => setTimeout(done, 0))
      last = performance.now()
    }
  }
  if (!signal.aborted) paint()
}
