import { expect, it } from 'vitest'
import { baseLayer, lockLayer, addToLayer, moveToLayer, layerRows } from '../src/notes/ink-layers'
import { eraseAt } from '../src/notes/ink-edit'
import { validMark } from '../src/notes/backup'
import type { Stroke } from '../src/notes/ink'
const a: Stroke = {
  color: '#000000',
  width: 2,
  marker: false,
  points: [
    [0, 10, 1],
    [500, 10, 1],
  ],
}
const b: Stroke = { ...a, layer: '批注', sheet: 0 }
it('仅擦除当前图层，整笔与局部擦均保留其他层和锁定对象', () => {
  const locked = lockLayer([a, b], baseLayer, true)
  expect(eraseAt(locked, [100, 10, 1], 20, true, baseLayer)).toBe(locked)
  expect(eraseAt(locked, [100, 10, 1], 20, true, '批注')).toEqual([locked[0]])
  const split = eraseAt(locked, [100, 10, 1], 20, false, '批注')
  expect(split).toHaveLength(3)
  expect(split[0]).toBe(locked[0])
  expect(split[2].layer).toBe('批注')
  expect(moveToLayer(locked, [b], baseLayer)).toBe(locked)
  expect(addToLayer(locked, baseLayer, [a])).toBe(locked)
})
it('图层顺序、文字和锁定状态经序列化校验保留', () => {
  const next = addToLayer([a, b], baseLayer, [
    { ...a, points: [[20, 50, 1], [370, 100, 1]], text: '批注文字', textLines: ['批注文字'] },
  ])
  expect(next.at(-1)).toBe(b)
  const moved = moveToLayer(next, [next[1]], '批注')
  const roundtrip = JSON.parse(JSON.stringify(lockLayer(moved, '批注', true)))
  expect(layerRows(roundtrip, '批注')).toEqual([
    { name: '批注', count: 2, locked: true },
    { name: baseLayer, count: 1, locked: false },
  ])
  const mark = {
    id: 5,
    label: '笔记',
    note: '',
    quote: '',
    at: { chapter: 0, ratio: 0, percent: 0 },
    ink: roundtrip,
  }
  expect(validMark(mark)).toBe(true)
  expect(validMark({ ...mark, ink: [{ ...a, layer: ' ' }] })).toBe(false)
})
