import { escapeText, type Chapter } from './common'
import { decodePlain } from './text-codec'

export const encodings = {
  auto: '自动识别',
  'utf-8': 'UTF-8',
  gb18030: '简体中文 · GB18030 / GBK',
  big5: '繁体中文 · Big5',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  shift_jis: '日文 · Shift JIS',
  'windows-1252': '西文 · Windows 1252',
}
export type TextOptions = {
  encoding: keyof typeof encodings
  headings: 'auto' | 'number' | 'markdown' | 'custom' | 'none'
  pattern: string
  join: boolean
  clean: boolean
}
export const autoText: TextOptions = {
  encoding: 'auto',
  headings: 'auto',
  pattern: '卷#',
  join: false,
  clean: false,
}
export const textKey = (id: string) => 'latice-text-format-' + id
export function readTextOptions(id: string): TextOptions {
  const saved = localStorage.getItem(textKey(id))
  if (saved) {
    try {
      const settings = JSON.parse(saved)
      if (typeof settings?.pattern === 'string' && Object.hasOwn(encodings, settings.encoding))
        return { ...autoText, ...settings }
    } catch {
      /* A broken preference must never keep a book from opening. */
    }
  }
  return autoText
}

const digits = /[零〇一二三四五六七八九十百千萬万两壹贰叁肆伍陆柒捌玖拾佰仟\d０-９]+/g
function headingRule(options: TextOptions) {
  switch (options.headings) {
    case 'none':
      return () => false
    case 'number':
      return (s: string) => /^[\d０-９]{1,7}([.、．：:](?![\d０-９])|\s+|$)/.test(s)
    case 'markdown':
      return (s: string) => /^#{1,6}\s+\S/.test(s)
    case 'custom': {
      // Match a literal prefix with a single numeric slot. No user-provided RegExp.
      const prefix = options.pattern.trim().slice(0, 40)
      const [left, right] = prefix.split('#')
      return (s: string) => {
        if (!prefix || !s.startsWith(left)) return false
        if (right === undefined) return true
        const suffix = s.slice(left.length).trimStart()
        digits.lastIndex = 0
        const match = digits.exec(suffix)
        return (
          !!match &&
          match.index === 0 &&
          suffix.slice(match[0].length).trimStart().startsWith(right.trimStart())
        )
      }
    }
    default:
      return (s: string) => chapterLine.test(s)
  }
}

export function decodeText(bytes: Uint8Array, options: TextOptions = autoText, partial = false) {
  if (options.encoding !== 'auto') return new TextDecoder(options.encoding).decode(bytes, { stream: partial })
  return decodePlain(bytes, partial)
}

const chapterLine =
  /^(?:第\s*[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟\d０-９]+\s*[章节卷回篇部集幕話话節]|序章|序言|前言|楔子|引子|尾声|后记|番外|附录|(?:chapter|part|book)\s+(?:\d+|[a-z]+)\b|prologue\b|epilogue\b)/i

export function textChapters(text: string, options: TextOptions = autoText): Chapter[] {
  const isHeading = headingRule(options)
  if (options.clean)
    text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u00ad\ufeff]/g, '')
  if (options.join) {
    const rows = text.replace(/\r\n?/g, '\n').split('\n')
    let a = '',
      heading = false
    for (let i = 0; i < rows.length; i++) {
      const b = rows[i].trim()
      const nextHeading = b.length <= 90 && isHeading(b)
      const join =
        a &&
        b &&
        !heading &&
        !nextHeading &&
        !/[。！？；：!?;:.”」』]$/.test(a) &&
        !/^[\u3000\t]|^ {2}/.test(rows[i])
      const separator = join ? (/[a-z0-9]$/i.test(a) && /^[a-z0-9]/i.test(b) ? ' ' : '') : '\n'
      rows[i] = separator + b
      heading = nextHeading
      a = b
    }
    text = rows.join('')
  }
  const chapters: Chapter[] = []
  let title = ''
  let html = ''
  function flush() {
    if (html)
      chapters.push({
        title: title || (chapters.length ? '第 ' + (chapters.length + 1) + ' 节' : '正文'),
        ...(!title && { automaticTitle: true }),
        html,
      })
    title = html = ''
  }
  for (const [raw] of text.matchAll(/[^\r\n]+/g)) {
    const line = raw.trim()
    if (!line) continue
    if (line.length <= 90 && isHeading(line)) {
      flush()
      title = line
      html = '<h2>' + escapeText(line) + '</h2>'
      continue
    }
    // Bound the amount of text rendered at once, including files with no newlines.
    for (let pos = 0; pos < line.length;) {
      if (html.length >= 24000) flush()
      let end = Math.min(line.length, pos + 12000)
      if (end < line.length && /[\uD800-\uDBFF]/.test(line[end - 1])) end--
      html += '<p>' + escapeText(line.slice(pos, end)) + '</p>'
      pos = end
    }
  }
  flush()
  return chapters
}
