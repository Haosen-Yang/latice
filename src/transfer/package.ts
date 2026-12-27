import {
  extensions,
  fileId,
  notebook,
  originalFile,
  parse,
  sampleBook,
  type Book,
  type Mark,
  type Position,
} from '../library'
import { reconcile } from './mark-plan'
import { appleDevice } from '../platform'
import { validMark } from '../notes/backup'

// ArkWeb's file bridge accepts 128 MiB after base64 encoding the JSON itself.
const maxBytes = 96 * 1024 * 1024
const oversize = '书库包超过 96 MiB，请分批选择较小的文件。'
const version = 'latice-library/1'
// A classic has a stable public identifier, so also verify its actual EPUB bytes.
const editions: Record<string, string> = {
  'classic-23873': '0870a708c9f309147cda50b4a5a3c43b7940ebcdecafad0dbd439fcac0e124a5',
  'classic-24226': 'cf8e93da9b546f621673900385a9a63c4f9c5b7076ae2bb051da485a7a55cc07',
  'classic-25192': '3c9fdf073026d4def0d953d082d5bfcfbc0d9846ed3bad3cd1d8c4541920a406',
  'classic-25288': '079c50d2fd3921780c7e37be45c5f8c3c0c47e246333a3ebb04ec12b5d89b878',
  'classic-27166': '689841fa24b7070c9b096dcddb4c906d42703069c0c783f604511ed36753b922',
  'classic-52323': 'fb0cc9a34409850cc0efd048502e102065436f108147316bcd422ac8b4bef09e',
}
type Source = { name: string; data: string }
type Stored = { book: Book; progress?: Position; source?: Source }
type Positions = Record<string, { progress: Position }>
type Step = (index: number, total: number) => void
export type Incoming = {
  book: Book
  file?: File
  bytes?: ArrayBuffer
  progress?: Position
  existed: boolean
  addedMarks: number
}
import { archiveFields, position } from './archive'
export { archiveFields } from './archive'
function base64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const input = new FileReader()
    input.onerror = () => reject(input.error)
    input.onload = () => resolve(String(input.result).split(',')[1])
    input.readAsDataURL(file)
  })
}
function safeName(s: string) {
  return typeof s === 'string' && s.length > 0 && !/[\\/:*?"<>|\x00-\x1f]/.test(s) && s !== '.' && s !== '..'
}
export async function exportLibrary(books: Book[], positions: Positions, step: Step) {
  const chunks: BlobPart[] = ['{"version":"' + version + '","items":[']
  let remaining = maxBytes - 128
  for (const [i, b] of books.entries()) {
    step(i + 1, books.length)
    const item: Stored = { book: archiveFields(b) }
    if (b.id !== notebook.id) {
      const file = await originalFile(b)
      if (Math.ceil(file.size / 3) * 4 > remaining) throw Error(oversize)
      const name = safeName(file.name) ? file.name : 'document.' + b.format.toLowerCase()
      item.source = { name, data: await base64(file) }
      if (positions[b.id]) item.progress = position(positions[b.id].progress)
    }
    const encoded = new Blob([i ? ',' : '', JSON.stringify(item)])
    remaining -= encoded.size
    if (remaining < 0) throw Error(oversize)
    chunks.push(encoded)
  }
  return new Blob([...chunks, ']}'], { type: 'application/json' })
}

const date = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
const unit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1
export function validate({ book: b, progress: p }: Stored) {
  if (
    !b ||
    typeof b.id !== 'string' ||
    typeof b.title !== 'string' ||
    !b.title.trim() ||
    typeof b.format !== 'string' ||
    !date(b.added) ||
    (b.author !== undefined && typeof b.author !== 'string') ||
    (b.group !== undefined && (typeof b.group !== 'string' || b.group.length > 24)) ||
    (b.jacket !== undefined &&
      (typeof b.jacket !== 'string' ||
        b.jacket.length > 2000000 ||
        !/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(b.jacket))) ||
    (b.opened !== undefined && !date(b.opened)) ||
    (b.finishedAt !== undefined && !date(b.finishedAt)) ||
    (b.want !== undefined && typeof b.want !== 'boolean') ||
    (b.favorite !== undefined && typeof b.favorite !== 'boolean') ||
    (b.marks !== undefined && (!Array.isArray(b.marks) || !b.marks.every(validMark))) ||
    (p !== undefined &&
      (!p ||
        !Number.isSafeInteger(p.chapter) ||
        p.chapter < 0 ||
        !unit(p.ratio) ||
        !unit(p.percent) ||
        (p.edition !== undefined && p.edition !== 2) ||
        (p.textOffset !== undefined && (!Number.isSafeInteger(p.textOffset) || p.textOffset < 0))))
  )
    throw Error('书籍信息或笔记损坏，未导入。')
  if (b.marks && new Set(b.marks.map((m) => m.id)).size !== b.marks.length)
    throw Error('同一本书含重复笔记编号，未导入。')
}
function decode(item: Stored) {
  const { source, book } = item
  if (!source || !safeName(source.name) || typeof source.data !== 'string')
    throw Error('原文件缺失或文件名无效。')
  const type = source.name.split('.').at(-1)!.toLowerCase()
  if (!extensions.includes(type) || type.toUpperCase() !== book.format) throw Error('原文件格式无效。')
  const text = atob(source.data)
  const data = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i)
  const digest = fileId(data.buffer)
  // Accept signed-off copies of the previous sample, including its notes.
  // Standalone imports must still match their own content-based id.
  const oldMountainBook =
    book.id === 'classic-25288' &&
    digest === '9fb75b09fe4b97768daf3b1d8404c5b0cc6a275ed38359d408abe91691f5ee19'
  if (!oldMountainBook && digest !== (book.example === undefined ? book.id : editions[book.id]))
    throw Error('《' + book.title + '》原文件校验失败，未导入。')
  return { file: new File([data], source.name), bytes: data.buffer }
}
export function missingMarks(current: Book | undefined, incoming: Mark[] = []) {
  const ids = new Set(current?.marks?.map((m) => m.id))
  for (const item of current?.trash || []) ids.add(item.mark.id)
  return incoming.filter((m) => !ids.has(m.id))
}
export async function inspectLibrary(file: File, local: Book[], positions: Positions, step: Step) {
  if (file.size > maxBytes) throw Error(oversize)
  const input = JSON.parse(await file.text())
  if (input?.version === 'moyu-notes/1') throw Error('这是笔记备份，请返回上一页选择「导入备份」。')
  if (input?.version !== version || !Array.isArray(input.items) || !input.items.length)
    throw Error('请选择由 latice 导出的书库包。')
  const seen = new Map<string, Incoming>()
  const known = new Map(local.map((b) => [b.id, b]))
  const mapped = new Map<string, string>()
  for (const [classic, hash] of Object.entries(editions)) {
    if (known.has(classic) && !known.has(hash)) mapped.set(hash, classic)
    if (known.has(hash) && !known.has(classic)) mapped.set(classic, hash)
  }
  const rows: Incoming[] = []
  const duplicates: { row: Incoming; marks: Mark[] }[] = []
  for (let i = 0; i < input.items.length; i++) {
    step(i + 1, input.items.length)
    const item: Stored = input.items[i]
    if (!item) throw Error('书库包内容不完整。')
    validate(item)
    let book = archiveFields(item.book)
    if (book.id === notebook.id) {
      if (item.source || item.progress || seen.has(notebook.id)) throw Error('随手记数据无效。')
      const addedMarks = missingMarks(known.get(book.id), book.marks).length
      const row = {
        book: { ...notebook, marks: book.marks },
        addedMarks,
        existed: true,
      }
      rows.push(row)
      seen.set(notebook.id, row)
      continue
    }
    const sample = sampleBook(book.id)
    if (sample) {
      if (book.format !== 'EPUB') throw Error('内置试读书格式无效。')
      book.example = sample.example
    } else if (!/^[0-9a-f]{64}$/.test(book.id)) throw Error('无法识别书籍编号。')
    const { bytes, file } = decode({ ...item, book })
    // Release encoded source text before parsing the next document.
    item.source = undefined
    // A manually imported copy of a built-in EPUB uses a content hash as its id.
    const hash = editions[book.id] || book.id
    const classic = Object.keys(editions).find((id) => editions[id] === hash)
    const existing = known.get(book.id) || known.get(hash) || (classic ? known.get(classic) : undefined)
    if (existing) {
      book.id = existing.id
      book.example = existing.example
    }
    const progress = item.progress && !positions[book.id] ? position(item.progress) : undefined
    const same = seen.get(hash)
    mapped.set(item.book.id, same?.book.id || book.id)
    if (same) {
      if (book.marks?.length) duplicates.push({ row: same, marks: book.marks })
      same.progress ??= progress
      input.items[i] = null
      continue
    }
    if (!sample && !existing) {
      // Reuse the regular importer and reconstruct the cover instead of trusting an external URL.
      const parsed = await parse(file, appleDevice ? undefined : bytes)
      book.cover = (parsed.doc ?? parsed.pdf).cover
      parsed.pdf?.destroy()
    }
    const addedMarks = missingMarks(existing, book.marks).length
    const row = {
      book,
      bytes: appleDevice ? bytes : undefined,
      file,
      progress,
      addedMarks,
      existed: !!existing,
    }
    rows.push(row)
    seen.set(hash, row)
    input.items[i] = null
  }
  for (const { book } of rows)
    for (const mark of book.marks || [])
      for (const ref of mark.links || []) ref.bookId = mapped.get(ref.bookId) || ref.bookId
  const existing = new Map(local.map((book) => [book.id, book]))
  const plan = reconcile(
    rows.map(({ book }) => ({ id: book.id, title: book.title, marks: book.marks || [] })),
    rows.map(({ book }) => existing.get(book.id) || { ...book, marks: [] }),
  )
  for (const row of rows) {
    row.book.marks = plan.changes.get(row.book.id) || []
    row.addedMarks = row.book.marks.length
  }
  // A built-in book and a manually imported copy may share bytes and
  // mark IDs. Reconcile each additional copy against both the device and the
  // already staged rows so a different handwritten note is never discarded.
  for (const { row, marks } of duplicates) {
    const { id, title } = row.book
    const local = existing.get(id)
    for (const mark of marks)
      for (const ref of mark.links || []) ref.bookId = mapped.get(ref.bookId) || ref.bookId
    const target = {
      ...row.book,
      trash: local?.trash,
      marks: [...(local?.marks || []), ...(row.book.marks || [])],
    }
    const extra = reconcile([{ id, title, marks }], [target]).changes.get(id)
    if (extra?.length) {
      row.book.marks = [...(row.book.marks || []), ...extra]
      row.addedMarks += extra.length
    }
  }
  return rows
}
