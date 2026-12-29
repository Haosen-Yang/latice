import { nextMarkId } from './notes/id'
import { forgetDocument, recentDocument, rememberDocument } from './reading-cache'
import { appleDevice } from './platform'
import type { Stroke, InkSheet } from './notes/ink'
import { openDB, type DBSchema } from 'idb'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { ParsedDocument } from './formats'
import type { PdfBook } from './pdf'

export type Position = { chapter: number; ratio: number; percent: number; textOffset?: number; edition?: 2 }
export type Mark = {
  id: number
  modifiedAt?: number
  at: Position
  label: string
  quote: string
  note: string
  color?: string
  offset?: number
  ink?: Stroke[]
  sheets?: InkSheet[]
  pdfInk?: boolean
  /** CSS position relative to the first cited character, plus paper-to-pixel scale. */
  marginInk?: {dx:number;dy:number;scale:number}
  pdfText?: boolean
  photos?: string[]
  /** Number of text lines before each image. Omitted in legacy notes with trailing images. */
  photoLines?: number[]
  photoSizes?: number[]
  hasTitle?: boolean
  links?: { bookId: string; id: number }[]
  pinned?: boolean
  folder?: string
}
export type Book = {
  id: string
  title: string
  author?: string
  catalog?: import('./book-catalog').BookCatalog
  format: string
  cover?: string
  example?: number
  group?: string
  favorite?: boolean
  want?: boolean
  finishedAt?: number
  jacket?: string
  added: number
  opened?: number
  marks?: Mark[]
  trash?: { mark: Mark; deletedAt: number }[]
}
export const notebook: Book = {
  id: 'notebook',
  title: '随手记',
  added: 0,
  format: '笔记',
  marks: [],
}
export type Content = { pdf: PdfBook; doc?: never } | { doc: ParsedDocument; pdf?: never }
// WebKit can reject File/Blob in IndexedDB. Keep legacy File records readable.
type Original = File | { name: string; type: string; bytes: ArrayBuffer }
export function storedDocument(file: File, bytes: ArrayBuffer): Original {
  return appleDevice ? { name: file.name, type: file.type, bytes } : file
}
const mobile = import.meta.env.MODE === 'android'
interface Removed {
  book: Book
  removed: number
  original?: Original
}
interface Shelf extends DBSchema {
  removed: { key: number; value: Removed; indexes: { byBook: string } }
  revisions: { key: [string, number, number]; value: Mark }
  books: { key: string; value: Book }
  originals: { key: string; value: Original }
}
export const extensions = [
  'epub',
  'pdf',
  'docx',
  'doc',
  'xlsx',
  'csv',
  'tsv',
  'odt',
  'odp',
  'pptx',
  'ppt',
  'txt',
  'md',
  'markdown',
  'html',
  'htm',
  'fb2',
  'mobi',
  'azw3',
  'cbz',
  'zip',
]
const samples = [
  ['25192', '浮生六记', '沈复'],
  ['25288', '山海经', '佚名'],
  ['27166', '呐喊', '鲁迅'],
  ['52323', '唐诗三百首', '蘅塘退士'],
  ['23873', '诗经', '佚名'],
  ['24226', '史记', '司马迁'],
]
export function sampleBook(id: string): Book | undefined {
  const i = samples.findIndex(([key]) => 'classic-' + key === id)
  if (i < 0) return
  const [, title, author] = samples[i]
  return {
    id,
    title,
    author,
    example: i,
    group: '公版经典',
    format: 'EPUB',
    added: 6 - i,
  }
}
const db = openDB<Shelf>('moyu-library', mobile ? 2 : 1, {
  upgrade(database, old) {
    if (old === 0) {
      const shelf = database.createObjectStore('books', { keyPath: 'id' })
      database.createObjectStore('originals')
      samples.forEach(([id]) => shelf.put(sampleBook('classic-' + id)!))
    }
    if (mobile && old < 2) {
      database.createObjectStore('removed', { autoIncrement: true }).createIndex('byBook', 'book.id')
      database.createObjectStore('revisions')
    }
  },
})
export async function libraryWrite(versions = false, fromCloud = false) {
  const tx = (await db).transaction(
    mobile && versions ? ['books', 'originals', 'revisions'] : ['books', 'originals'],
    'readwrite',
  )
  if (mobile && !fromCloud)
    tx.addEventListener('complete', () => window.dispatchEvent(new Event('latice-library-saved')))
  return tx
}
export const listBooks = async () => (await db).getAll('books')
export async function removedBookIds() {
  const store = (await db).transaction('removed').store
  const ids = new Set<string>()
  for (let c = await store.index('byBook').openKeyCursor(); c; c = await c.continue()) ids.add(c.key)
  return ids
}
function notifyLibrary() {
  shelfChanges?.postMessage('changed')
  if (mobile) window.dispatchEvent(new Event('latice-library-saved'))
}
export const shelfChanges =
  typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('moyu-shelf-changes')
// A menu or editor may have been open while another tab changed this book.
// Read and modify the latest copy within one IndexedDB write transaction.
export async function saveBook(id: string, change: (current: Book) => Book, revision?: Mark | Mark[]) {
  const tx = (await db).transaction(mobile && revision ? ['books', 'revisions'] : ['books'], 'readwrite')
  const current = (await tx.objectStore('books').get(id)) ?? (id === notebook.id ? notebook : null)
  if (!current) throw Error('本机找不到这本书。')
  const next = change(current)
  if (mobile && revision) {
    const history = tx.objectStore('revisions')
    for (const prior of Array.isArray(revision) ? revision : [revision]) {
      const keys = await history.getAllKeys(versionRange(id, prior.id))
      const stamp = Math.max(Date.now(), (keys.at(-1)?.[2] || 0) + 1)
      await history.add(prior, [id, prior.id, stamp])
      for (const key of keys.slice(0, -7)) await history.delete(key)
    }
  }
  await tx.objectStore('books').put(next)
  await tx.done
  notifyLibrary()
  return next
}

export type BookFields = Partial<
  Pick<Book, 'favorite' | 'group' | 'title' | 'author' | 'want' | 'finishedAt' | 'jacket' | 'catalog'>
>
export async function patchBooks(ids: string[], patch: BookFields) {
  const tx = (await db).transaction('books', 'readwrite')
  const updated: Book[] = []
  for (const id of ids) {
    const current = await tx.store.get(id)
    if (!current || id === notebook.id) continue
    const next = { ...current, ...patch }
    await tx.store.put(next)
    updated.push(next)
  }
  await tx.done
  notifyLibrary()
  return updated
}
export function appendMark(book: Book, mark: Mark) {
  return saveBook(book.id, (current) => {
    const marks = current.marks || []
    return {
      ...current,
      marks: [{ ...mark, id: nextMarkId(current) }, ...marks],
    }
  })
}
export function versionRange(book: string, id: number) {
  return IDBKeyRange.bound([book, id, 0], [book, id, Number.MAX_SAFE_INTEGER])
}
export async function noteVersions(book: string, id: number) {
  const store = (await db).transaction('revisions').store
  const keys = await store.getAllKeys(versionRange(book, id))
  return keys.reverse().map((k) => k[2])
}
export async function previousNote(book: string, id: number, stamp: number) {
  return (await db).get('revisions', [book, id, stamp])
}
export async function removeBook(book: Book) {
  if (book.id === notebook.id) throw Error('不能移除笔记本')
  forgetDocument(book.id)
  const tx = (await db).transaction(
    mobile ? ['books', 'originals', 'removed'] : ['books', 'originals'],
    'readwrite',
  )
  const shelf = tx.objectStore('books'),
    originals = tx.objectStore('originals')
  let key: number | undefined
  if (mobile) {
    const current = await shelf.get(book.id)
    if (!current) throw Error('此书已移除')
    const original = await originals.get(book.id)
    key = await tx.objectStore('removed').add({ book: current, original, removed: Date.now() })
  }
  await Promise.all([shelf.delete(book.id), originals.delete(book.id), tx.done])
  notifyLibrary()
  return key
}

export async function removedBooks() {
  const result: { key: number; title: string; removed: number; count: number; format: string }[] = []
  let cursor = await (await db).transaction('removed').store.openCursor(null, 'prev')
  while (cursor) {
    const { book, removed } = cursor.value
    result.push({
      key: cursor.key,
      title: book.title,
      removed,
      count: book.marks?.length || 0,
      format: book.format,
    })
    cursor = await cursor.continue()
  }
  return result
}
export async function recoverBook(key: number, purge = false) {
  const tx = (await db).transaction(['books', 'originals', 'removed', 'revisions'], 'readwrite')
  const bin = tx.objectStore('removed'),
    live = tx.objectStore('books')
  const entry = await bin.get(key)
  if (!entry) throw Error('该记录已经处理')
  const { book, original } = entry
  const exists = await live.getKey(book.id)
  if (!purge) {
    if (exists) throw Error('书库里已存在这本书，为保护两份笔记，未覆盖现有内容。')
    await live.add(book)
    if (original) await tx.objectStore('originals').put(original, book.id)
  }
  await bin.delete(key)
  if (purge && !exists && !(await bin.index('byBook').count(book.id))) {
    await tx.objectStore('revisions').delete(IDBKeyRange.bound([book.id], [book.id, []]))
  }
  await tx.done
  if (purge && !exists) {
    localStorage.removeItem('latice-pad-' + book.id)
    localStorage.removeItem('latice-questions-' + book.id)
  }
  notifyLibrary()
  return book
}
// A mobile import already holds the bytes for hashing. Parsers may transfer
// this buffer to a worker, so the durable original must stay independent.
export async function parse(
  file: File,
  bytes?: ArrayBuffer,
  start = 0,
  reopening = false,
  bookId?: string,
): Promise<Content> {
  if (/\.pdf$/i.test(file.name))
    return { pdf: await (await import('./pdf')).openPdf(file, bytes, !reopening) }
  return { doc: await (await import('./formats')).parseDocument(file, bytes, start, bookId) }
}
export async function originalFile(book: Book) {
  // Old releases cached the damaged transcription in IndexedDB. The
  // built-in title always owns its bundled edition, including on export.
  // A user's standalone EPUB has a content id and never takes this path.
  if (book.id === 'classic-25288' && book.example === sampleBook(book.id)?.example) {
    const res = await fetch('/books/25288.epub')
    if (!res.ok) throw new Error('无法读取内置《山海经》。')
    return new File([await res.blob()], book.title + '.epub', { type: 'application/epub+zip' })
  }
  let original = await (await db).get('originals', book.id)
  if (!original && book.example !== undefined) {
    const res = await fetch('/books/' + samples[book.example][0] + '.epub')
    if (!res.ok) throw new Error('无法获取示例书，请检查阅读服务。')
    const bytes = await res.arrayBuffer()
    original = new File([bytes], book.title + '.epub')
    await (await db).put('originals', storedDocument(original, bytes), book.id)
  }
  if (!original) throw new Error('本地原文件不存在，请重新导入。')
  return original instanceof File
    ? original
    : new File([original.bytes], original.name, { type: original.type })
}
// Corrections are normal revisioned notes. A deleted note should reveal the
// original text again, including in the library assistant and text export.
export function pdfCorrections(marks?: Mark[]) {
  const pages = new Map<number, string>()
  for (const mark of marks ?? []) {
    if (mark.pdfText && mark.note && !pages.has(mark.at.chapter)) pages.set(mark.at.chapter, mark.note)
  }
  return pages
}
// A tap can land while the shelf is preparing the same built-in book.
// Share just this read, leaving eviction to the bounded document cache.
const pendingSamples = new Map<string, Promise<ParsedDocument | undefined>>()
async function readSample(id: string, example: number) {
  const prepared = await fetch('/books/' + samples[example][0] + '.json')
  if (!prepared.ok) return
  const doc: ParsedDocument = await prepared.json()
  rememberDocument(id, doc)
  return doc
}
export async function loadContent(book: Book, start = 0) {
  const cached = recentDocument(book.id)
  if (cached) return { doc: cached }
  if (
    import.meta.env.MODE === 'android' &&
    book.example !== undefined &&
    sampleBook(book.id)?.example === book.example &&
    document.documentElement.hasAttribute('data-prepared-books')
  ) {
    // The six built-in books were already sanitised by our EPUB parser at build time.
    let reading = pendingSamples.get(book.id)
    if (!reading) {
      reading = readSample(book.id, book.example).finally(() => pendingSamples.delete(book.id))
      pendingSamples.set(book.id, reading)
    }
    const doc = await reading
    if (doc) return { doc }
  }
  const content = await parse(await originalFile(book), undefined, start, mobile, book.id)
  if (content.pdf) content.pdf.corrections = pdfCorrections(book.marks)
  if (mobile && content.doc) rememberDocument(book.id, content.doc)
  return content
}
export const fileId = (bytes: ArrayBuffer) => bytesToHex(sha256(new Uint8Array(bytes)))

function checkImport(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError')
}

function readImport(file: File, signal?: AbortSignal) {
  checkImport(signal)
  if (!signal) return file.arrayBuffer()
  // Picking a cloud-backed file can leave a single read pending for a long
  // time. FileReader can release that read on Back, unlike Blob.arrayBuffer.
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    const stop = () => reader.abort()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.onabort = () => reject(new DOMException('Import cancelled', 'AbortError'))
    reader.onloadend = () => signal.removeEventListener('abort', stop)
    signal.addEventListener('abort', stop, { once: true })
    reader.readAsArrayBuffer(file)
  })
}

export async function importBook(
  file: File,
  openAfterImport = false,
  signal?: AbortSignal,
): Promise<{ book: Book; duplicate: boolean; parsed?: Content }> {
  const ext = file.name.split('.').at(-1)!.toLowerCase()
  if (!extensions.includes(ext)) throw new Error('暂不支持这种格式')
  const bytes = await readImport(file, signal)
  checkImport(signal)
  const id =
    mobile && crypto.subtle
      ? bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
      : fileId(bytes)
  const database = await db
  const existing = await database.get('books', id)
  checkImport(signal)
  if (existing) return { book: existing, duplicate: true }
  if (mobile) {
    const key = await database.getKeyFromIndex('removed', 'byBook', id)
    checkImport(signal)
    if (key !== undefined) return { book: await recoverBook(key), duplicate: false }
  }
  const original = storedDocument(file, bytes)
  const content = await parse(file, mobile && original instanceof File ? bytes : undefined)
  if (signal?.aborted) {
    content.pdf?.destroy()
    checkImport(signal)
  }
  const result = content.pdf ?? content.doc
  const book: Book = {
    id,
    title: result.title || file.name.replace(/\.[^.]+$/, ''),
    author: result.author,
    cover: result.cover,
    added: Date.now(),
    format: ext.toUpperCase(),
  }
  const retain = import.meta.env.MODE === 'android' && openAfterImport
  if (!retain) content.pdf?.destroy()
  try {
    // Once a write starts, finish the book and original in the same transaction.
    // The caller counts this import even if Stop was pressed during the commit.
    const tx = database.transaction(['books', 'originals'], 'readwrite')
    // Another tab may have imported this file while its contents were being parsed.
    const concurrent = await tx.objectStore('books').get(id)
    if (concurrent) {
      await tx.done
      return { book: concurrent, duplicate: true, parsed: retain ? content : undefined }
    }
    await Promise.all([
      tx.objectStore('books').add(book),
      tx.objectStore('originals').put(original, id),
      tx.done,
    ])
    if (mobile && content.doc) rememberDocument(id, content.doc)
    if (mobile) window.dispatchEvent(new Event('latice-library-saved'))
    return { book, duplicate: false, parsed: retain ? content : undefined }
  } catch (error) {
    if (retain) content.pdf?.destroy()
    throw error
  }
}
export function readJson<T>(key: string, initial: T): T {
  const value = localStorage.getItem(key)
  if (!value) return initial
  try {
    return JSON.parse(value) ?? initial
  } catch {
    return initial
  }
}
export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))
export const percent = (fraction: number) => (fraction >= 1 ? 100 : Math.floor(fraction * 100)) + '%'

export async function mergeNotes(changes: Map<string, Mark[]>) {
  const tx = (await db).transaction('books', 'readwrite')
  const merged: { book: Book; count: number }[] = []
  for (const [id, items] of changes) {
    const book = (await tx.store.get(id)) ?? (id === notebook.id ? notebook : null)
    if (!book) continue
    const known = new Set(book.marks?.map((m) => m.id))
    for (const item of book.trash || []) known.add(item.mark.id)
    const additions = items.filter((m) => !known.has(m.id))
    const marks = [...additions, ...(book.marks || [])].sort((a, b) => b.id - a.id)
    const next = { ...book, marks }
    await tx.store.put(next)
    merged.push({ book: next, count: additions.length })
  }
  await tx.done
  notifyLibrary()
  return merged
}
