import type { Mark } from '../library'
import { splitTitle, joinTitle, type TextContent } from './documentText'

export type Article = TextContent & Pick<Mark, 'photos' | 'photoLines' | 'photoSizes'>
export type Block = { text: string } | { src: string; index: number; size?: number }

const lineCount = (s: string) => (s ? s.split('\n').length : 0)
const breaks = (s: string) => s.split('\n').length - 1

// Leads are measured in lines in the portable note, and in body rows inside
// the editor. Never embed attachment data or control tokens in editable text.
export function readArticle(m: Mark, free: boolean): Article {
  const first = m.note.split('\n', 1)[0]
  const body =
    free && m.hasTitle
      ? { title: first, note: m.note.slice(first.length + 1) }
      : splitTitle(m.note, free && m.hasTitle === undefined ? m.label : undefined)
  return {
    title: body.title,
    note: body.note,
    photos: m.photos,
    photoSizes: m.photoSizes,
    photoLines: m.photoLines?.map((n) => Math.max(0, n - Number(!!body.title))),
  }
}

export function writeArticle(article: Article) {
  const note = joinTitle(article)
  const hasTitle = !!article.title?.trim()
  const offset = hasTitle
    ? 1
    : -breaks(article.note.slice(0, article.note.length - article.note.trimStart().length))
  const total = lineCount(note)
  return {
    note,
    hasTitle,
    photos: article.photos?.length ? article.photos : undefined,
    photoSizes: article.photos?.length ? article.photoSizes : undefined,
    photoLines: article.photos?.length
      ? article.photoLines?.map((n) => Math.min(total, Math.max(0, n + offset)))
      : undefined,
  }
}

export function blocks({ note, photos = [], photoLines, photoSizes }: Article): Block[] {
  const lines = note ? note.split('\n') : []
  const out: Block[] = []
  let row = 0
  for (const [index, src] of photos.entries()) {
    const until = Math.min(photoLines?.[index] ?? lines.length, lines.length)
    while (row < until) out.push({ text: lines[row++] })
    out.push({ src, index, size: photoSizes?.[index] })
  }
  while (row < lines.length) out.push({ text: lines[row++] })
  return out
}

export function articleFrom(blocks: Block[]): Article {
  const lines: string[] = [],
    photos: string[] = [],
    photoSizes: number[] = [],
    photoLines: number[] = []
  for (const row of blocks) {
    if ('text' in row) lines.push(...row.text.split('\n'))
    else {
      photos.push(row.src)
      photoSizes.push(row.size ?? 100)
      photoLines.push(lines.length)
    }
  }
  return {
    note: lines.join('\n'),
    photos,
    photoLines,
    photoSizes: photoSizes.some((s) => s !== 100) ? photoSizes : undefined,
  }
}

export function moveBlock(list: Block[], from: number, to: number) {
  const next = list.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return articleFrom(next)
}

// A caret within a paragraph splits it. At a boundary the image goes into
// that gap. At the end, let the writer continue below the picture on Return.
export function insertPhotos(article: Article, added: string[], caret: number): Article {
  const { note, photos = [] } = article
  const before = note.slice(0, caret),
    after = note.slice(caret)
  const boundary = before.endsWith('\n') || after.startsWith('\n')
  const split = !!before && !!after && !boundary
  const line = breaks(before) + Number(!!before && !before.endsWith('\n'))
  const positions = article.photoLines ?? photos.map(() => lineCount(note))
  const at = positions.filter((n) => n <= line - Number(split)).length
  return {
    note: split ? before + '\n' + after : note,
    photos: [...photos.slice(0, at), ...added, ...photos.slice(at)],
    photoSizes: article.photoSizes && [
      ...article.photoSizes.slice(0, at),
      ...added.map(() => 100),
      ...article.photoSizes.slice(at),
    ],
    photoLines: [
      ...positions.slice(0, at),
      ...added.map(() => line),
      ...positions.slice(at).map((n) => n + Number(split)),
    ],
  }
}

// Adjust boundaries after a textarea edit, preserving the unchanged prefix
// and suffix. A normal keystroke doesn't need to traverse attached photos.
export function shiftImages({ note, photoLines }: Article, next: string) {
  if (!photoLines?.length || note === next) return photoLines
  let start = 0
  while (start < next.length && next[start] === note[start]) start++
  let oldEnd = note.length,
    newEnd = next.length
  while (oldEnd > start && newEnd > start && note[oldEnd - 1] === next[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  const delta = breaks(next.slice(start, newEnd)) - breaks(note.slice(start, oldEnd))
  if (!delta && next) return photoLines
  const before = note.slice(0, start)
  const atEnd = start === note.length || note[start] === '\n'
  const row = breaks(before) + Number(atEnd && !!before && !before.endsWith('\n'))
  const total = lineCount(next)
  return photoLines.map((n) => Math.min(total, n <= row ? n : Math.max(row, n + delta)))
}

export function reorderedSizes(article: Pick<Article, 'photos' | 'photoSizes'>, photos?: string[]) {
  if (!photos?.length || !article.photoSizes) return
  const positions = article.photos!.map((src, i) => ({ src, size: article.photoSizes![i] }))
  return photos.map((src) => {
    const at = positions.findIndex((p) => p.src === src)
    return at < 0 ? 100 : positions.splice(at, 1)[0].size
  })
}

export function markdownArticle(article: Article, escape: (s: string) => string) {
  if (!article.photos?.length) return escape(article.note)
  const out: string[] = []
  let lines: string[] = []
  for (const row of blocks(article)) {
    if ('text' in row) lines.push(row.text)
    else {
      if (lines.length) out.push(escape(lines.join('\n')))
      lines = []
      out.push('![图片 ' + (row.index + 1) + '](' + row.src + ')')
    }
  }
  if (lines.length) out.push(escape(lines.join('\n')))
  return out.join('\n\n')
}
