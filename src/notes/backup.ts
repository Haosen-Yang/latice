import { reconcile } from '../transfer/mark-plan'
import { archiveFields } from '../transfer/archive'
import { templates, tints, validGuide } from './paper'
import { validPhotos } from './photo-data'
import type { Book, Mark } from '../library'
import { maxSheets, type Stroke, type Point } from './ink'
import { validLayer } from './ink-layers'

export function backup(books: Book[], organizer?: import('../transfer/organizer').Organizer) {
  return JSON.stringify({
    version: 'moyu-notes/1',
    time: new Date().toISOString(),
    organizer,
    items: books.filter((b) => b.marks?.length).map(({ id, title, marks }) => ({ id, title, marks })),
  })
}
const text = (s: unknown) => typeof s === 'string'
const unit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1
const color = (val: string) => typeof val === 'string' && /^#[a-fA-F\d]{6}$/.test(val)
function validMargin(m: Stroke['margin']) {
  return (
    m === undefined ||
    (!!m &&
      Number.isSafeInteger(m.offset) &&
      m.offset >= 0 &&
      typeof m.quote === 'string' &&
      m.quote.length <= 128 &&
      [m.dx, m.dy].every((n) => Number.isFinite(n) && Math.abs(n) <= 4096) &&
      ((m.end === undefined && m.span === undefined) ||
        (m.end !== undefined &&
          Number.isSafeInteger(m.end) &&
          m.end > m.offset &&
          typeof m.span === 'string' &&
          m.span.length === m.end - m.offset &&
          m.span.length <= 2402)))
  )
}
function validStroke(s: Stroke) {
  return (
    s &&
    (s.sheet === undefined || (Number.isInteger(s.sheet) && s.sheet >= 0 && s.sheet < maxSheets)) &&
    (s.brush === undefined || s.brush === 'ball' || s.brush === 'pencil') &&
    validMargin(s.margin) &&
    (s.layer === undefined || validLayer(s.layer)) &&
    (s.group === undefined || (typeof s.group === 'string' && s.group.length >= 1 && s.group.length <= 64)) &&
    (s.locked === undefined || typeof s.locked === 'boolean') &&
    (s.portrait === undefined || typeof s.portrait === 'boolean') &&
    (s.paper === undefined || (Number.isInteger(s.paper) && s.paper >= 0 && s.paper < templates.length)) &&
    (s.tint === undefined || (Number.isInteger(s.tint) && s.tint >= 0 && s.tint < tints.length)) &&
    color(s.color) &&
    typeof s.marker === 'boolean' &&
    Number.isFinite(s.width) &&
    s.width >= 1 &&
    s.width <= 12 &&
    Array.isArray(s.points) &&
    s.points.length > 0 &&
    s.points.every(
      (p: Point) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && p[2] > 0 && p[2] <= 2,
    ) &&
    ((s.text === undefined && s.textLines === undefined) ||
      (typeof s.text === 'string' &&
        s.text.trim().length > 0 &&
        s.text.length <= 600 &&
        Array.isArray(s.textLines) &&
        s.textLines.length > 0 &&
        s.textLines.length <= 40 &&
        s.textLines.every((line) => typeof line === 'string' && line.length <= 600) &&
        s.textLines.join('') === s.text.replace(/\n/g, '') &&
        !s.marker &&
        s.points.length === 2 &&
        s.points[1][0] > s.points[0][0] &&
        s.points[1][1] > s.points[0][1] &&
        s.points[1][1] - s.points[0][1] <= 1401))
  )
}
export function validMark(m: Mark) {
  return (
    m &&
    Number.isSafeInteger(m.id) &&
    m.id > 0 &&
    m.id <= 8640000000000000 &&
    (m.modifiedAt === undefined ||
      (Number.isSafeInteger(m.modifiedAt) && m.modifiedAt > 0 && m.modifiedAt <= 8640000000000000)) &&
    text(m.note) &&
    text(m.label) &&
    text(m.quote) &&
    validPhotos(m.photos) &&
    (m.photoSizes === undefined ||
      (Array.isArray(m.photoSizes) &&
        m.photoSizes.length === m.photos?.length &&
        m.photoSizes.every((n) => Number.isFinite(n) && n >= 20 && n <= 100))) &&
    (m.hasTitle === undefined || typeof m.hasTitle === 'boolean') &&
    (m.photoLines === undefined ||
      (Array.isArray(m.photoLines) &&
        m.photoLines.length === m.photos?.length &&
        (m.photoLines.at(-1) ?? 0) <= (m.note ? m.note.split('\n').length : 0) &&
        m.photoLines.every((n, i, lines) => Number.isSafeInteger(n) && n >= (lines[i - 1] ?? 0)))) &&
    (m.sheets === undefined ||
      (Array.isArray(m.sheets) &&
        m.sheets.length > 0 &&
        m.sheets.length <= maxSheets &&
        m.sheets.every(
          (p) =>
            p &&
            typeof p.portrait === 'boolean' &&
            (p.guide === undefined || validGuide(p.guide)) &&
            (p.transcript === undefined ||
              (typeof p.transcript === 'string' && p.transcript.length <= 50000)) &&
            (p.views === undefined ||
              (Array.isArray(p.views) &&
                p.views.length <= 24 &&
                p.views.every(
                  (v) =>
                    v &&
                    typeof v.name === 'string' &&
                    v.name.length >= 1 &&
                    v.name.length <= 36 &&
                    Number.isFinite(v.x) &&
                    Math.abs(v.x) <= 500000 &&
                    Number.isFinite(v.y) &&
                    Math.abs(v.y) <= 500000 &&
                    Number.isFinite(v.k) &&
                    v.k >= 0.01 &&
                    v.k <= 24,
                ))) &&
            (p.board === undefined || typeof p.board === 'boolean') &&
            (p.photo === undefined ||
              (!!p.photo &&
                validPhotos([p.photo.src]) &&
                [p.photo.x, p.photo.y, p.photo.w, p.photo.h].every(Number.isFinite) &&
                p.photo.w > 0 &&
                p.photo.h > 0 &&
                (p.board ||
                  (p.photo.x >= 0 &&
                    p.photo.y >= 0 &&
                    p.photo.x + p.photo.w <= 1001 &&
                    p.photo.y + p.photo.h <= 2001)))) &&
            Number.isInteger(p.paper) &&
            p.paper >= 0 &&
            p.paper < templates.length &&
            Number.isInteger(p.tint) &&
            p.tint >= 0 &&
            p.tint < tints.length,
        ))) &&
    (m.pinned === undefined || typeof m.pinned === 'boolean') &&
    (m.folder === undefined ||
      (text(m.folder) &&
        m.folder === m.folder.trim() &&
        m.folder.length > 0 &&
        m.folder.length <= 40 &&
        !/[\r\n]/.test(m.folder))) &&
    (m.links === undefined ||
      (Array.isArray(m.links) &&
        m.links.length <= 50 &&
        m.links.every(
          (ref) =>
            ref &&
            text(ref.bookId) &&
            /^[a-zA-Z0-9_-]{1,128}$/.test(ref.bookId) &&
            Number.isSafeInteger(ref.id) &&
            ref.id > 0 &&
            ref.id <= 8640000000000000,
        ))) &&
    (m.color === undefined || m.color === '' || color(m.color)) &&
    m.at &&
    (m.at.textOffset === undefined || (Number.isSafeInteger(m.at.textOffset) && m.at.textOffset >= 0)) &&
    (m.at.edition === undefined || m.at.edition === 2) &&
    unit(m.at.percent) &&
    unit(m.at.ratio) &&
    Number.isSafeInteger(m.at.chapter) &&
    m.at.chapter >= 0 &&
    (m.marginInk === undefined ||
      (!!m.marginInk &&
        [m.marginInk.dx, m.marginInk.dy].every((n) => Number.isFinite(n) && Math.abs(n) <= 4096) &&
        Number.isFinite(m.marginInk.scale) &&
        m.marginInk.scale >= 0.005 &&
        m.marginInk.scale <= 5)) &&
    (m.pdfInk === undefined || typeof m.pdfInk === 'boolean') &&
    (m.pdfText === undefined || typeof m.pdfText === 'boolean') &&
    (m.offset === undefined || (Number.isSafeInteger(m.offset) && m.offset >= 0)) &&
    (m.ink === undefined || (Array.isArray(m.ink) && m.ink.every(validStroke)))
  )
}
export function planRestore(raw: string, books: Book[], policy: 'copy' | 'skip' = 'skip') {
  const input = JSON.parse(raw)
  if (input?.version === 'latice-library/1') throw Error('这是书库包，请选择「迁移书库」导入。')
  if (input?.version !== 'moyu-notes/1' || !Array.isArray(input.items))
    throw Error('请选择 latice 导出的笔记备份。')
  for (const group of input.items) {
    if (
      !group ||
      !text(group.title) ||
      !text(group.id) ||
      !Array.isArray(group.marks) ||
      !group.marks.every(validMark)
    )
      throw Error('备份中有损坏的记录，未导入。')
    group.marks = archiveFields(group).marks
  }
  return { ...reconcile(input.items, books, policy), organizer: input.organizer }
}
