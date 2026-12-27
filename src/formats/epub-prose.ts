import { escapeText } from './common'

// Large single-chapter TXT conversions often contain nothing but headings
// and plain paragraphs. Generate fresh tags from this tiny grammar, escaping
// every string. Any formatting, inline object, entity or ambiguous markup
// goes through the ordinary inert parser and DOMPurify instead.
const shell =
  /^\s*(?:<\?xml\s[^>]{1,512}>\s*)?(?:<!DOCTYPE\s+html>\s*)?<html(?:\s+xmlns=["']http:\/\/www.w3.org\/1999\/xhtml["'])?>\s*(?:<head>\s*(?:<title>[^<]*<\/title>\s*)?<\/head>\s*)?<body>/i
const paragraph = /<(p|h[1-6])>([^<]*)<\/\1>/iy
export function plainChapter(source: string) {
  if (source.length < 32768 || source.length > 16 * 1024 * 1024 || /[&\x00]/.test(source)) return
  const open = shell.exec(source)
  let text = source
  if (open) {
    const end = source.lastIndexOf('</body>')
    if (end < open[0].length || !/^<\/body>\s*<\/html>\s*$/i.test(source.slice(end))) return
    text = source.slice(open[0].length, end)
  }
  if (text.includes('\r')) text = text.replace(/\r\n?/g, '\n')
  const result: string[] = []
  let title = '',
    cursor = 0,
    visible = false
  while (cursor < text.length) {
    const at = text.indexOf('<', cursor)
    const gap = at < 0 ? text.slice(cursor) : text.slice(cursor, at)
    if (gap.trim()) return
    if (gap) result.push(escapeText(gap))
    if (at < 0) break
    paragraph.lastIndex = at
    const row = paragraph.exec(text)
    if (!row) return
    const tag = row[1].toLowerCase()
    const body = row[2]
    if (!visible && body.trim()) visible = true
    if (!title && tag !== 'p') title = body.trim()
    result.push('<' + tag + '>', escapeText(body), '</' + tag + '>')
    cursor = paragraph.lastIndex
  }
  if (visible) return { title, html: result.join('') }
}
