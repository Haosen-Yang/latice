import { picture, prepareSheet, type Stroke } from './ink'
import { sheetCount } from './ink-edit'
import { noteLines } from './writingText'
import { findTables, formulas, type Table } from './study-blocks'
import type { Entry } from './review'
import type { Book } from '../library'

export type ParagraphStyle = 'title' | 'heading' | 'body' | 'quote' | 'meta' | 'code' | 'math'
export type PrintPart =
  | { kind: 'text'; text: string; style: ParagraphStyle; plain?: boolean }
  | { kind: 'table'; data: Table }
  | { kind: 'image'; src: string; size: number; alt: string }
export type PrintOptions = { quote: boolean; photos: boolean; ink: boolean }
export const waitFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export function* runs(text: string, plain = false): Generator<{ text: string; style: string }> {
  if (plain) {
    yield { text, style: '' }
    return
  }
  let cursor = 0
  for (const item of formulas(text)) {
    yield* emphasis(text.slice(cursor, item.from))
    yield { style: 'math', text: item.source }
    cursor = item.to
  }
  yield* emphasis(text.slice(cursor))
}
function* emphasis(text: string) {
  let cursor = 0
  for (const item of text.matchAll(/(`|\*\*\*|\*\*|\*|~~|==|\+\+)(.+?)\1/g)) {
    if (item.index > cursor) yield { text: text.slice(cursor, item.index), style: '' }
    yield { text: item[2], style: item[1] }
    cursor = item.index + item[0].length
  }
  if (cursor < text.length) yield { text: text.slice(cursor), style: '' }
}
export async function* documentParts(
  entries: Entry[],
  books: Book[],
  options: PrintOptions,
): AsyncGenerator<PrintPart> {
  const text = (text: string, style: ParagraphStyle = 'body', plain = true): PrintPart => ({
    kind: 'text',
    text,
    style,
    plain,
  })
  const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
  for (const { book, mark: m } of entries) {
    const title = m.hasTitle ? m.note.split('\n', 1)[0] : m.label
    const firstRow = m.hasTitle ? 1 : 0
    yield text(title || m.label || '笔记', 'title')
    yield text([book.title, m.folder, date.format(m.id)].filter(Boolean).join('  ·  '), 'meta')
    if (options.quote && m.quote) for (const line of m.quote.split(/\r?\n/)) yield text(line, 'quote')
    const photos = options.photos ? (m.photos ?? []) : []
    let index = 0
    function* before(row: number): Generator<PrintPart> {
      while (index < photos.length && (m.photoLines?.[index] ?? Infinity) <= row) {
        yield {
          kind: 'image',
          src: photos[index],
          alt: '配图 ' + (index + 1),
          size: m.photoSizes?.[index] ?? 100,
        }
        index++
      }
    }
    const tables = findTables(m.note)
    let skip = -1
    for (const line of noteLines(m.note)) {
      if (line.row < firstRow) continue
      yield* before(line.row)
      if (line.row <= skip) continue
      const table = tables.get(line.row)
      if (table) {
        yield { kind: 'table', data: table.data }
        skip = table.last
        continue
      }
      const { prefix, code, checkbox } = line
      if (code) {
        yield text(line.text, 'code')
        continue
      }
      const bullet =
        checkbox !== undefined
          ? line.done
            ? '☑ '
            : '☐ '
          : /^[-+*]$/.test(prefix)
            ? '• '
            : /^\d/.test(prefix)
              ? prefix + ' '
              : ''
      const style = prefix.startsWith('#')
        ? 'heading'
        : prefix === '>'
          ? 'quote'
          : line.text.startsWith('$$') && line.text.endsWith('$$')
            ? 'math'
            : 'body'
      yield text('  '.repeat(line.indent) + bullet + line.text, style, false)
    }
    yield* before(Infinity)
    if (options.ink && (m.ink?.length || m.sheets?.some((s) => s.photo || s.transcript))) {
      const strokes = m.ink ?? []
      const pages = Array.from({ length: sheetCount(strokes, m.sheets) }, () => [] as Stroke[])
      for (const line of strokes) pages[line.sheet ?? 0].push(line)
      for (const [i, page] of pages.entries()) {
        const sheet = m.sheets?.[i]
        if (!page.length && !sheet?.photo && !sheet?.transcript) continue
        if (page.length || sheet?.photo) {
          if (sheet?.photo) await prepareSheet(sheet)
          yield { kind: 'image', src: picture(page, sheet), alt: '手写第 ' + (i + 1) + ' 页', size: 100 }
        }
        if (sheet?.transcript) {
          yield text('手写文字  ·  第 ' + (i + 1) + ' 页', 'meta')
          for (const line of sheet.transcript.split(/\r?\n/)) yield text(line)
        }
      }
    }
    for (const link of m.links ?? []) {
      const target = books.find((b) => b.id === link.bookId)
      const label = target?.marks?.find((mark) => mark.id === link.id)?.label
      if (label && target) yield text('关联  ·  ' + target.title + ' / ' + label, 'meta')
    }
  }
}
export async function decodeImage(src: string) {
  if (!/^data:image\/(?:png|jpeg);base64,/.test(src))
    throw Error('无法读取这张配图，请更换图片或取消勾选配图。')
  const image = new Image()
  image.src = src
  await image.decode()
  if (!image.naturalWidth || !image.naturalHeight) throw Error('图片解码失败。')
  return image
}
export function imageBox(image: HTMLImageElement, percent: number, maxWidth: number, maxHeight: number) {
  const scale = Math.min(
    (maxWidth * Math.min(100, Math.max(5, percent))) / 100 / image.naturalWidth,
    maxHeight / image.naturalHeight,
  )
  return { width: image.naturalWidth * scale, height: image.naturalHeight * scale }
}
