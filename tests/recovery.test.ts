import { describe, expect, it } from 'vitest'
import type { Book, Mark } from '../src/library'
import { validMark, planRestore, backup } from '../src/notes/backup'
import { linkedRecords, mediaFirst, reconcile } from '../src/transfer/mark-plan'
import { retainedVersions, type Version } from '../src/transfer/vault'
import { mergeBookInfo } from '../src/transfer/book-merge'
import { readPeers, editPeers } from '../src/transfer/peers'
import { retentionOrder, type Snapshot } from '../src/transfer/recovery'

const root: Mark = { id: 220, note: '原稿', at: { chapter: 0, ratio: 0, percent: 0 }, quote: '', label: '' }
const copy: Mark = { ...root, note: '另一版本' }
const book: Book = { id: 'book1', format: 'TXT', title: '故事', added: 123, marks: [root] }
describe('local recovery', () => {
  it('preserves different versions, redirects incoming links, and deduplicates the next restore', () => {
    const a = { ...book, marks: [copy] }
    const b = { ...book, id: 'book2', marks: [{ ...copy, links: [{ id: copy.id, bookId: book.id }] }] }
    const local = [book, { ...book, id: b.id }]
    const plan = planRestore(backup([a, b]), local, 'copy')
    expect(plan.copies.size).toBe(2)
    const first = plan.changes.get(a.id)![0]
    expect(first.id).not.toBe(root.id)
    expect(plan.changes.get(b.id)![0].links![0].id).toBe(first.id)
    const saved = local.map((b) => ({ ...b, marks: [...b.marks!, ...plan.changes.get(b.id)!] }))
    expect(planRestore(backup([a, b]), saved, 'copy').total).toBe(0)
    expect(root.note).toBe('原稿')
  })
  it('restores a linked cycle once and can include its unchecked records together', () => {
    const local = [book, { ...book, id: 'book2' }, { ...book, id: 'book3' }]
    const incoming = local.map((b, i) => ({
      ...b,
      marks: [{ ...copy, links: [{ bookId: local[(i + 1) % 3].id, id: copy.id }] }],
    }))
    const first = reconcile(incoming, local)
    expect(first.total).toBe(3)
    const hidden = new Set([...first.copies].filter((k) => !k.startsWith('book1#')))
    expect(linkedRecords(first.changes, hidden)).toEqual(hidden)
    const saved = local.map((b) => ({ ...b, marks: [...b.marks!, ...first.changes.get(b.id)!] }))
    expect(reconcile(incoming, saved).total).toBe(0)
    incoming[2].marks[0].note = '不同版本'
    expect(reconcile(incoming, saved).total).toBe(3)
  })
  it('keeps originals and preferences in history when daily notes fill the index', () => {
    const versions = Array.from(
      { length: 48 },
      (_, i) =>
        ({
          id: String(i),
          at: 48 - i,
          assets: { [i === 47 ? 'books' : i === 46 ? 'prefs' : 'notes']: { size: 3, parts: ['part'] } },
        }) as Version,
    )
    const kept = retainedVersions(versions)
    expect(kept.length).toBe(32)
    expect(kept[0]).toBe(versions[0])
    expect(kept.slice(-2)).toEqual(versions.slice(-2))
  })
  it('merges offline book metadata field by field, asking only about divergent values', () => {
    const from = { ...book, author: '旧', catalog: { tags: ['过时', '小说'] } }
    const here = {
      ...book,
      author: '本机',
      group: '文摘',
      catalog: { publisher: '甲', tags: ['小说', '中文'] },
    }
    const there = { ...book, author: '网盘', catalog: { series: '丛书', tags: ['小说', '过时', '文学'] } }
    const result = mergeBookInfo(here, there, from)
    expect(result.fields).toEqual([{ name: '作者', here: '本机', there: '网盘' }])
    const saved = mergeBookInfo(here, there, from, 'there')
    expect(saved.fields).toEqual([])
    expect(saved.book).toMatchObject({
      author: '网盘',
      group: '文摘',
      catalog: { series: '丛书', publisher: '甲', tags: ['小说', '文学', '中文'] },
    })
  })
  it('restores an item in the trash only under a new id after deliberate rescue', () => {
    const local = { ...book, marks: [], trash: [{ mark: root, deletedAt: 12 }] }
    const incoming = [{ id: book.id, title: book.title, marks: [root] }]
    expect(reconcile(incoming, [local]).total).toBe(0)
    const plan = reconcile(incoming, [local], 'rescue')
    expect(plan.changes.get(book.id)![0].id).not.toBe(root.id)
    expect(local.trash[0].mark).toEqual(root)
  })
  it('rejects duplicate IDs, invalid anchors and non-finite margin placement before applying', () => {
    expect(() => planRestore(backup([{ ...book, marks: [root, copy] }]), [book], 'copy')).toThrow(/重复/)
    expect(validMark({ ...root, at: { ...root.at, textOffset: -1 } })).toBe(false)
    for (const n of [0.004, 5.001, NaN])
      expect(validMark({ ...root, marginInk: { dx: 1, dy: 2, scale: n } })).toBe(false)
    for (const dx of [Infinity, -4097])
      expect(validMark({ ...root, marginInk: { dx, dy: 2, scale: 1 } })).toBe(false)
    const marginInk = { dx: -4096, dy: 4096, scale: 0.005 }
    const raw = backup([{ ...book, marks: [{ ...root, marginInk: { ...marginInk, extra: 'bad' } } as Mark] }])
    expect(planRestore(raw, [{ ...book, marks: [] }], 'copy').changes.get(book.id)![0].marginInk).toEqual(
      marginInk,
    )
  })
  it('preserves handwriting transcripts, grouped lines and named views without untrusted fields', () => {
    const view = { name: '山脉', x: 500000, y: -500000, k: 0.01 }
    const sheet = { paper: 0, tint: 0, portrait: false, board: true, transcript: '原手稿', views: [view] }
    const stroke = {
      width: 1,
      color: '#ff0011',
      marker: false,
      group: '1',
      points: [[1, 2, 1] as [number, number, number]],
    }
    const mark = { ...root, ink: [stroke], sheets: [sheet] }
    const raw = backup([
      { ...book, marks: [{ ...mark, sheets: [{ ...sheet, views: [Object.assign({ extra: 123 }, view)] }] }] },
    ])
    const restored = planRestore(raw, [{ ...book, marks: [] }], 'copy').changes.get(book.id)![0]
    expect(restored).toEqual(mark)
    for (const invalid of [{ name: '' }, { k: 0 }, { x: Infinity }, { y: -500001 }, { k: 24.01 }]) {
      expect(validMark({ ...mark, sheets: [{ ...sheet, views: [{ ...view, ...invalid }] }] })).toBe(false)
    }
    for (const group of ['', 'a'.repeat(65)])
      expect(validMark({ ...mark, ink: [{ ...stroke, group }] })).toBe(false)
    expect(validMark({ ...mark, sheets: [{ ...sheet, transcript: 'x'.repeat(50001) }] })).toBe(false)
    expect(validMark({ ...mark, sheets: [{ ...sheet, views: Array(25).fill(view) }] })).toBe(false)
  })
  it('retains inline anchors and highlighted spans when restoring handwriting', () => {
    const span = '山海𠀀'
    const margin = { dx: 11, dy: -3, offset: 6, quote: span, span, end: 6 + span.length }
    const stroke = {
      width: 1,
      color: '#ffaa11',
      marker: true,
      points: [[1, 2, 1] as [number, number, number]],
    }
    const raw = backup([
      {
        ...book,
        marks: [{ ...root, ink: [{ ...stroke, margin: Object.assign({ privateField: 3 }, margin) }] }],
      },
    ])
    expect(
      planRestore(raw, [{ ...book, marks: [] }], 'copy').changes.get(book.id)![0].ink![0].margin,
    ).toEqual(margin)
    for (const invalid of [
      { offset: -1 },
      { quote: null },
      { dy: Infinity },
      { end: 0 },
      { end: 7 },
      { span: undefined },
    ]) {
      expect(
        validMark({ ...root, ink: [{ ...stroke, margin: { ...margin, ...invalid } as typeof margin }] }),
      ).toBe(false)
    }
  })
  it('keeps large media aligned after a caption edit', () => {
    const m = { ...root, photos: ['a'.repeat(1048576)] }
    expect(JSON.stringify(mediaFirst(m)).slice(0, 1048576)).toBe(
      JSON.stringify(mediaFirst({ ...m, note: '改' })).slice(0, 1048576),
    )
  })
  it('retains manual snapshots and recent daily points during frequent changes', () => {
    const now = new Date(2026, 5, 17, 12).getTime()
    const values = Array.from(
      { length: 80 },
      (_, i) => ({ at: now - i * 10000, manual: i === 61 }) as Snapshot,
    )
    const last = { at: new Date(2026, 5, 16, 12).getTime(), manual: false } as Snapshot
    const first = [...retentionOrder([...values, last])].slice(0, 31)
    expect(first).toContain(values[0])
    expect(first).toContain(values[61])
    expect(first).toContain(last)
  })

  it('keeps the newest snapshot of yesterday when a burst of edits crosses local midnight', () => {
    const midnight = new Date(2026, 5, 17).getTime()
    const values = Array.from(
      { length: 80 },
      (_, i) => ({ at: midnight + (60 - i) * 10000, manual: false }) as Snapshot,
    )
    const previousDay = { at: new Date(2026, 5, 15, 12).getTime(), manual: false } as Snapshot
    const first = [...retentionOrder([...values, previousDay])].slice(0, 31)
    expect(first).toContain(values[0])
    expect(first).toContain(values[61]) // 23:59:50, the latest entry on June 16
    expect(first).not.toContain(values[62])
    expect(first).toContain(previousDay)
  })
})
describe('optional device names', () => {
  const id = '3'.repeat(32),
    rival = '4'.repeat(32)
  it('filters untrusted fields, updates only registered devices and respects removal', () => {
    const clean = readPeers([
      { id, label: '我的手机', at: 3, private: 'secret' },
      { id: rival, label: '\u202E名', at: 9 },
    ])
    expect(clean).toEqual([{ id, label: '我的手机', at: 3 }])
    expect(editPeers(clean, rival)).toBe(clean)
    expect(editPeers(clean, id, undefined, 8)[0].at).toBe(8)
    const next = editPeers(clean, rival, { register: '平板' }, 9)
    expect(() => editPeers(next, id, { register: '平板' })).toThrow(/同名/)
    const removed = editPeers(next, id, { remove: rival })
    expect(editPeers(removed, rival)).toEqual(clean)
  })
})
