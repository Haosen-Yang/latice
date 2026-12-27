import { describe, it, expect } from 'vitest'
import { InkModel, InkStroke, hits } from '../harmony/entry/src/main/ets/pen/InkModel'
import { planRestore, backup } from '../src/notes/backup'
import type { Book } from '../src/library'

describe('HarmonyOS native ink', () => {
  it('uses one active pointer, keeps pressure, clamps the paper and retains dots', () => {
    const model = new InkModel('1', [])
    model.down(7, '#252831', 4, false, false)
    expect(model.sample(8, 100, 100, 0.8)).toBe(false)
    model.sample(7, -5, 5, 0.1)
    model.sample(7, 1400, 605, 0.9)
    expect(model.finish(8)).toBeNull()
    const patch = model.finish(7)!
    expect(patch.add[0].points).toEqual([
      [0, 5, 0.52],
      [1000, 600, 1.48],
    ])
    model.down(9, '#305DD1', 3, false, false)
    model.sample(9, 400, 10, 0)
    expect(model.finish(9)!.add[0].points).toHaveLength(1)
    expect(model.finish(9)).toBeNull()
  })
  it('reproduces native edits, erasure, undo and redo in the local reading engine', () => {
    const model = new InkModel('23', [])
    const copy: InkStroke[] = []
    function sync(p: ReturnType<InkModel['finish']>) {
      expect(p?.session).toBe('23')
      copy.splice(p!.index, p!.remove, ...p!.add)
      expect(copy).toEqual(model.lines)
    }
    for (const y of [20, 120, 220]) {
      model.down(1, '#252831', 6, y === 120, false)
      model.sample(1, 10, y, 0.4)
      model.sample(1, 850, y, 0.6)
      sync(model.finish(1))
    }
    expect(hits(copy[1], 100, 120)).toBe(true)
    model.down(1, '#252831', 6, false, true)
    model.sample(1, 200, 120, 0.4)
    sync(model.finish(1))
    expect(copy).toHaveLength(2)
    sync(model.history(true))
    expect(copy[1].marker).toBe(true)
    sync(model.history(false))
    expect(copy).toHaveLength(2)
    const book = {
      id: 'notebook',
      title: '随手记',
      format: '笔记',
      added: 0,
      marks: [
        {
          id: 1,
          label: '手写笔记',
          quote: '',
          note: '',
          at: { chapter: 0, ratio: 0, percent: 0 },
          ink: copy,
        },
      ],
    } as Book
    const restore = planRestore(backup([book]), [{ ...book, marks: [] }])
    expect(restore.changes.get('notebook')?.[0].ink).toEqual(copy)
  })
})
