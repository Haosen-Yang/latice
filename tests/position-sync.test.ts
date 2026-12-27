import { describe, it, expect } from 'vitest'
import { queuedPositions, rebaseQueued } from '../src/transfer/receipts'
import { positionChanges, resolvePosition, versionsOf, type Previous } from '../src/transfer/position-history'
import { mergeProgress } from '../src/webdav'
const at = (n: number, updatedAt = 12, dirty = true) => ({
  progress: { chapter: n, percent: 0.5, ratio: 0.2, textOffset: 15 },
  updatedAt,
  dirty,
})
describe('offline position recovery', () => {
  it('keeps five distinct locations and lets the user undo a restore', () => {
    let rows: Previous = {}
    for (let n = 1; n <= 8; n++) {
      rows = positionChanges(rows, { b: at(n) }, { b: at(20) }, false).previous
    }
    rows = positionChanges(rows, { b: at(8) }, { b: at(20) }, false).previous
    expect(versionsOf(rows.b).map((x) => x.progress.chapter)).toEqual([8, 7, 6, 5, 4])
    const restored = resolvePosition(rows, 'b', versionsOf(rows.b)[2], at(20).progress)
    expect(versionsOf(restored.b).map((x) => x.progress.chapter)).toEqual([20, 8, 7, 5, 4])
    expect(restored.b.source).toBe('restore')
    const resolved = resolvePosition(restored, 'b', restored.b)
    expect(resolved.b.progress.chapter).toBe(8)
  })
  it('preserves a displaced remote position when a page turned while downloading', () => {
    const before = { b: at(1, 12, false) }
    const after = { b: at(2, 17, false) }
    expect(positionChanges({}, before, after, false).kept).toBe(0)
    expect(positionChanges({}, before, after, true).previous.b.progress.chapter).toBe(1)
    expect(positionChanges({}, before, after, false, { b: at(3) }).previous.b).toMatchObject({
      source: 'remote',
      progress: { chapter: 2 },
    })
  })
  it('distinguishes our own completed job from a newer edit on another device', () => {
    const cloud = { b: at(2, 20, false) }
    const receipt = queuedPositions('s', { b: at(2) }, cloud)
    const active = { b: at(3) }
    expect(mergeProgress(rebaseQueued('s', receipt, active, cloud), cloud).combined.b.progress.chapter).toBe(
      3,
    )
    expect(mergeProgress(rebaseQueued('s', receipt, { b: at(2) }, cloud), cloud).push).toBe(false)
    expect(rebaseQueued('s', receipt, active, { b: at(4, 20, false) })).toBe(active)
    expect(rebaseQueued('s', receipt, active, { b: at(2, 21, false) })).toBe(active)
    expect(rebaseQueued('other', receipt, active, cloud)).toBe(active)
    expect(active.b.updatedAt).toBe(12)
  })
})
