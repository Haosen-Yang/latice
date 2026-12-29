import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Book, Mark } from './library'
import { inkRecord, type InkBase } from './margin-anchor'
import { none, type Erased } from './margin-erase'
import type { Stroke } from './notes/ink'

export type PendingInk = { base?: InkBase; lines: Stroke[]; stamp: number }
// A user can erase the first handwritten word and keep a later one. Both
// normal save and crash recovery should link back to that surviving word.
export function pageRecord(base: InkBase, lines: Stroke[], stamp: number) {
  const anchor = lines[0]?.margin
  if (!anchor || anchor.offset === base.offset) return inkRecord(base, lines, stamp)
  return inkRecord(
    {
      ...base,
      at: { ...base.at, textOffset: anchor.offset },
      quote: anchor.quote,
      offset: anchor.offset,
      x: -anchor.dx,
      y: -anchor.dy,
    },
    lines,
    stamp,
  )
}
type Erasure = { id: number; modifiedAt?: number; original: string; indices: number[] }
type Draft = {
  version: 2
  stamp: number
  base?: InkBase
  parts: number
  ink: (Stroke | number)[]
  erased: Erasure[]
}

// Erasures must never be replayed against a different version of the mark.
// Store the original geometry's fingerprint once, not its photos or notes.
const fingerprints = new WeakMap<Mark, string>()
function fingerprint(mark: Mark) {
  let value = fingerprints.get(mark)
  if (!value) {
    value = bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(mark.ink))))
    fingerprints.set(mark, value)
  }
  return value
}

// The root contains the last few strokes and references to immutable batches.
// Save in screen units. Normalise for the notes editor only on commit/recovery.
// Write a batch before publishing its references so a full disk preserves the
// previous root. An undo can reuse old references without rewriting the ink.
const batch = 8
const partKey = (key: string, stamp: number, index: number) => 'latice-ink:' + key + ':' + stamp + ':' + index
export class MarginDraft {
  private snapshot: string | null = null
  private refs = new WeakMap<Stroke, number>()
  private parts = 0
  private stamp = 0

  constructor(
    private storage: Storage,
    private key: string,
  ) {}

  restore(book: Book) {
    const raw = this.storage.getItem(this.key)
    if (!raw) return
    const value = JSON.parse(raw) as Mark | Draft
    if (!('version' in value)) {
      // Before 0.8.3 drafts were already normalised marks.
      if (!value.marginInk || !value.ink?.length) throw Error('无法读取本机草稿。')
      this.snapshot = raw
      return { record: value, erased: none, stamp: value.id, changed: false }
    }
    const { stamp, parts, base, ink, erased } = value
    if (value.version !== 2 || !Number.isSafeInteger(parts) || parts < 0) throw Error('无法读取本机草稿。')
    const chunks = new Map<number, Stroke[]>()
    const lines = ink.map((line) => {
      if (typeof line !== 'number') return line
      const index = Math.floor(line / batch)
      if (!chunks.has(index)) {
        const data = this.storage.getItem(partKey(this.key, stamp, index))
        if (!data) throw Error('无法读取本机草稿。')
        chunks.set(index, JSON.parse(data))
      }
      return chunks.get(index)![line % batch]
    })
    if (lines.length && (!base || lines.some((line) => !line?.points?.length)))
      throw Error('无法读取本机草稿。')
    const record = base && lines.length ? pageRecord(base, lines, stamp) : undefined
    const mask = new Map<Mark, Set<number>>()
    let changed = false
    for (const item of erased) {
      const mark = book.marks?.find((m) => m.id === item.id)
      if (mark?.marginInk && mark.modifiedAt === item.modifiedAt && fingerprint(mark) === item.original)
        mask.set(mark, new Set(item.indices))
      else if (mark && mark.modifiedAt !== Math.max((item.modifiedAt ?? 0) + 1, stamp)) changed = true
    }
    this.snapshot = raw
    // A kill between sealing a batch and publishing the root can leave an
    // extra batch. Cleanup removes parts from the end, so keys stay contiguous.
    this.parts = Math.min(parts, this.storage.length)
    while (this.storage.getItem(partKey(this.key, stamp, this.parts)) !== null) this.parts++
    this.stamp = stamp
    return { stamp, record, erased: mask, changed }
  }

  write({ stamp, base, lines }: PendingInk, mask: Erased) {
    if (!lines.length && !mask.size) return this.clear()
    if (this.storage.getItem(this.key) !== this.snapshot) throw Error('笔迹已更新，请在原页重新擦除')
    const erased = Array.from(mask, ([mark, indices]) => ({
      id: mark.id,
      modifiedAt: mark.modifiedAt,
      original: fingerprint(mark),
      indices: [...indices],
    }))
    const fresh = lines.filter((line) => !this.refs.has(line))
    const seal =
      this.snapshot && (fresh.length >= batch || fresh.reduce((n, line) => n + line.points.length, 0) >= 160)
    const start = this.parts
    try {
      if (seal) {
        for (let first = 0; first < fresh.length; first += batch) {
          const chunk = fresh.slice(first, first + batch)
          this.storage.setItem(partKey(this.key, stamp, this.parts), JSON.stringify(chunk))
          chunk.forEach((line, i) => this.refs.set(line, this.parts * batch + i))
          this.parts++
        }
      }
      const ink = lines.map((line) => this.refs.get(line) ?? line)
      const next: Draft = { version: 2, stamp, base, parts: this.parts, ink, erased }
      const raw = JSON.stringify(next)
      this.storage.setItem(this.key, raw)
      this.stamp = stamp
      this.snapshot = raw
    } catch (error) {
      for (const line of fresh) this.refs.delete(line)
      while (this.parts > start) this.storage.removeItem(partKey(this.key, stamp, --this.parts))
      throw error
    }
  }

  clear() {
    if (!this.snapshot || this.storage.getItem(this.key) !== this.snapshot) return
    if (this.parts) {
      // Invalidate references before reclaiming the blobs. A process killed
      // during cleanup leaves an empty draft that can safely finish cleanup.
      const empty: Draft = { version: 2, stamp: this.stamp, parts: this.parts, ink: [], erased: [] }
      const tombstone = JSON.stringify(empty)
      try {
        this.storage.setItem(this.key, tombstone)
        this.snapshot = tombstone
      } catch (error) {
        // Some stores reject even a smaller value when full. A committed
        // sheet may now contain newer ink than this last successful draft.
        // Remove that obsolete root first so it cannot be replayed on open.
        if (!(error instanceof DOMException && error.name === 'QuotaExceededError')) throw error
        this.storage.removeItem(this.key)
        this.snapshot = null
      }
      for (let i = this.parts - 1; i >= 0; i--) this.storage.removeItem(partKey(this.key, this.stamp, i))
      this.refs = new WeakMap()
      this.parts = 0
    }
    if (this.snapshot) this.storage.removeItem(this.key)
    this.snapshot = null
  }
}
