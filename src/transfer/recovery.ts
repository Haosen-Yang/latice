import { openDB, type DBSchema } from 'idb'
import type { Mark, Position, Book } from '../library'
import type { Organizer } from './organizer'
import { archiveFields, position } from './archive'
import { validMark } from '../notes/backup'
import { mediaFirst, type Group } from './mark-plan'
import { bytesToHex } from '@noble/hashes/utils.js'

type Piece = { key: string; size: number }
type Note = { id: number; parts: Piece[] }
type Section = { id: string; title: string; notes: Note[]; position?: Position }
export type Capture = {
  organizer: Organizer
  progress: Record<string, { progress: Position }>
  manual: boolean
}
type Manifest = { books: Section[]; organizer: Organizer }
export type Snapshot = { at: number; manual: boolean; hash: string; payload: Manifest }
interface RecoveryDB extends DBSchema {
  points: { key: number; value: Snapshot }
  chunks: { key: string; value: Blob }
}
const cap = 192 * 1024 * 1024
const pieceSize = 512 * 1024
const name = 'latice-local-recovery'
const bad = '快照不完整或校验失败，当前内容没有更改。请尝试较早的快照。'
const store = () =>
  openDB<RecoveryDB>(name, 1, {
    upgrade(db) {
      db.createObjectStore('points', { keyPath: 'at' })
      db.createObjectStore('chunks')
    },
  })
async function digest(blob: Blob) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())))
}
const signature = (m: Manifest) => digest(new Blob([JSON.stringify(m)]))
function validPosition(p?: Position): p is Position {
  return (
    !!p &&
    Number.isSafeInteger(p.chapter) &&
    p.chapter >= 0 &&
    [p.ratio, p.percent].every((v) => Number.isFinite(v) && v >= 0 && v <= 1) &&
    (p.textOffset === undefined || (Number.isSafeInteger(p.textOffset) && p.textOffset >= 0)) &&
    (p.edition === undefined || p.edition === 2)
  )
}
export class DamagedSnapshot extends Error {
  constructor(public at: number) {
    super(bad)
  }
}
function readable(point: Snapshot) {
  const p = point.payload
  return (
    Array.isArray(p?.books) &&
    Array.isArray(p.organizer?.folders) &&
    Array.isArray(p.organizer?.rules) &&
    p.books.every(
      (b) =>
        Array.isArray(b?.notes) &&
        b.notes.every(
          (n) =>
            Array.isArray(n?.parts) &&
            n.parts.length > 0 &&
            n.parts.every(
              (c) =>
                typeof c?.key === 'string' &&
                c.key.length === 64 &&
                Number.isSafeInteger(c.size) &&
                c.size > 0 &&
                c.size <= pieceSize,
            ),
        ),
    )
  )
}
function include(point: Snapshot, kept: Map<string, number>) {
  for (const row of point.payload.books)
    for (const note of row.notes) for (const p of note.parts) kept.set(p.key, p.size)
}
const bytes = (kept: Map<string, number>) => [...kept.values()].reduce((a, b) => a + b, 0)

// Preserve manual checkpoints and a few recent days even during a long
// editing session. Always keep the new version and its immediate predecessor.
export function retentionOrder(previous: Snapshot[]) {
  const keep = new Set(previous.slice(0, 1))
  for (const old of previous.filter((p) => p.manual).slice(0, 8)) keep.add(old)
  const days = new Set<string>()
  for (const old of previous) {
    const day = new Date(old.at).toDateString()
    if (!days.has(day)) keep.add(old)
    days.add(day)
    if (days.size >= 7) break
  }
  for (const old of previous) keep.add(old)
  return keep
}

// A new snapshot is committed atomically with the missing chunks and
// removal of expired ones. A failed write leaves the old index intact.
export async function capture({ manual, organizer, progress }: Capture) {
  // Read from a separate worker so a large drawing cannot block a page turn.
  // Do not open the originals store or load document files.
  const lib = await openDB('moyu-library')
  let books: Book[]
  try {
    books = await lib.getAll('books')
  } finally {
    lib.close()
  }
  const payload: Manifest = { books: [], organizer }
  const staged = new Map<string, Blob>()
  const reused = new Set<string>()
  if (!manual) {
    const saved = await store()
    try {
      for (const key of await saved.getAllKeys('chunks')) reused.add(key)
    } finally {
      saved.close()
    }
  }
  const counted = new Set<string>()
  let size = 0
  for (const book of books) {
    const p = progress[book.id]?.progress
    const marks = book.marks ?? []
    if (!marks.length && !p) continue
    if (p && !validPosition(p)) throw Error('有一本书的阅读位置无效，请打开该书重新定位。')
    const row: Section = {
      id: book.id,
      title: book.title,
      notes: [],
      ...(p ? { position: position(p) } : {}),
    }
    for (const m of marks) {
      if (!validMark(m)) throw Error('有一条笔记格式异常，未覆盖已有快照。')
      const mark = archiveFields({ ...book, marks: [m] }).marks![0]
      const data = new Blob([JSON.stringify(mediaFirst(mark))])
      const parts: Piece[] = []
      for (let i = 0; i < data.size; i += pieceSize) {
        const part = data.slice(i, i + pieceSize)
        const key = await digest(part)
        parts.push({ key, size: part.size })
        if (!counted.has(key)) {
          counted.add(key)
          size += part.size
          if (size > cap) throw Error('笔记超过本机快照的容量，请通过迁移书库分批备份。')
          if (!reused.has(key)) staged.set(key, part)
        }
      }
      row.notes.push({ id: m.id, parts })
    }
    payload.books.push(row)
  }
  if (!payload.books.length && !organizer.rules.length && !organizer.folders.length) return 'empty'
  const hash = await signature(payload)
  const db = await store()
  const tx = db.transaction(['points', 'chunks'], 'readwrite')
  const points = tx.objectStore('points'),
    chunks = tx.objectStore('chunks')
  try {
    const previous = (await points.getAll()).reverse()
    if (previous.some((p) => !readable(p))) throw Error('有一份快照目录损坏，请先移除损坏的快照。')
    const latest = previous[0]
    if (!manual && latest?.hash === hash && !staged.size) {
      await tx.done
      return 'same'
    }
    const current = { at: Math.max(Date.now(), (latest?.at ?? 0) + 1), manual, hash, payload }
    const known = new Set(await chunks.getAllKeys())
    for (const key of counted)
      if (!staged.has(key) && !known.has(key)) throw Error('保存期间快照发生了变化，请重新保存。')
    const keep = new Map<string, number>()
    include(current, keep)
    let count = 1
    for (const old of retentionOrder(previous)) {
      const next = new Map(keep)
      include(old, next)
      if (count < 32 && bytes(next) <= cap && old.hash !== hash) {
        include(old, keep)
        count++
      } else await points.delete(old.at)
    }
    // Automatic saves reuse unchanged media. A manual save rewrites referenced
    // chunks so it can also repair a corrupt/missing part from the live notes.
    for (const key of known) {
      if (!keep.has(key)) await chunks.delete(key)
    }
    for (const [key, blob] of staged) await chunks.put(blob, key)
    await points.add(current)
    await tx.done
    return 'saved'
  } catch (error) {
    try {
      tx.abort()
    } catch {
      /* already aborted by IndexedDB */
    }
    await tx.done.catch(() => {})
    throw error
  } finally {
    db.close()
  }
}
export async function snapshots() {
  const db = await store()
  try {
    const points = (await db.getAll('points')).reverse()
    const chunks = new Map<string, number>()
    const rows = points.map((point) => {
      if (!readable(point))
        return {
          at: point.at,
          manual: point.manual,
          notes: 0,
          positions: 0,
          folders: 0,
          rules: 0,
          damaged: true,
        }
      const { books } = point.payload
      include(point, chunks)
      const notes = books.reduce((n, b) => n + b.notes.length, 0)
      const positions = books.filter((b) => b.position).length
      return {
        at: point.at,
        manual: point.manual,
        damaged: false,
        notes,
        positions,
        folders: point.payload.organizer.folders.length,
        rules: point.payload.organizer.rules.length,
      }
    })
    return { rows, size: bytes(chunks) }
  } finally {
    db.close()
  }
}
export async function readSnapshot(at: number) {
  const db = await store()
  const groups: Group[] = []
  const positions = new Map<string, Position>()
  try {
    const point = await db.get('points', at)
    if (!point) throw Error('快照已被移除。')
    if (!readable(point) || point.hash !== (await signature(point.payload))) throw new DamagedSnapshot(at)
    for (const row of point.payload.books) {
      if (!row.id || typeof row.title !== 'string' || (row.position && !validPosition(row.position)))
        throw new DamagedSnapshot(at)
      if (row.position) positions.set(row.id, row.position)
      const marks: Mark[] = []
      for (const ref of row.notes) {
        const parts: Blob[] = []
        for (const part of ref.parts) {
          const blob = await db.get('chunks', part.key)
          if (!blob || blob.size !== part.size || (await digest(blob)) !== part.key)
            throw new DamagedSnapshot(at)
          parts.push(blob)
        }
        const mark = JSON.parse(await new Blob(parts).text())
        if (!validMark(mark) || mark.id !== ref.id) throw new DamagedSnapshot(at)
        marks.push(mark)
      }
      groups.push({ id: row.id, title: row.title, marks })
    }
    return { groups, positions, organizer: point.payload.organizer }
  } finally {
    db.close()
  }
}

export async function removeSnapshot(at?: number) {
  const db = await store()
  const tx = db.transaction(['points', 'chunks'], 'readwrite')
  const points = tx.objectStore('points'),
    chunks = tx.objectStore('chunks')
  try {
    if (at === undefined) {
      await Promise.all([points.clear(), chunks.clear()])
    } else {
      const keep = new Map<string, number>()
      const remaining = (await points.getAll()).filter((p) => p.at !== at)
      await points.delete(at)
      // If another index is unreadable it may still refer to these chunks.
      if (remaining.every(readable)) {
        for (const p of remaining) include(p, keep)
        for (const k of await chunks.getAllKeys()) if (!keep.has(k)) await chunks.delete(k)
      }
    }
    await tx.done
  } finally {
    db.close()
  }
}
