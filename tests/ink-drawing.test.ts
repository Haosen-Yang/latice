import { it, expect } from 'vitest'
import { forceAt, inkSample, isPalm } from '../src/notes/ink-dynamics'
import { rotateInk, lasso, bounds, eraseAt } from '../src/notes/ink-edit'
import { initialSheets, arrange } from '../src/notes/leaf-order'
import { validGuide } from '../src/notes/paper'
import type { Point, Stroke } from '../src/notes/ink'

const stroke: Stroke = {
  width: 5,
  marker: false,
  color: '#352512',
  paper: 2,
  tint: 1,
  points: [
    [0, 300, 0.4],
    [1000, 300, 1.5],
  ],
}

it('压感曲线单调、有上下限且可调，钢笔收锋，圆珠笔和关闭压感的笔保持等宽', () => {
  expect(forceAt(0.4, 80)).toBeGreaterThan(forceAt(0.4, 20))
  expect(forceAt(0.8, 50)).toBeGreaterThan(forceAt(0.3, 50))
  expect(forceAt(-1, 0)).toBeGreaterThan(0)
  expect(forceAt(2, 100)).toBeLessThan(2)
  for (const [brush, pressure] of [
    ['ball', true],
    ['pencil', false],
    ['pen', false],
  ] as const) {
    const pt: Point = [24, 40, 1.62]
    inkSample(pt, [12, 20, 1], 10, 1, 30, brush, pressure, false)
    expect(pt[2]).toBe(1)
  }
  const end: Point = [101, 103, 0.2]
  inkSample(end, [100, 100, 1], 12, 0.4, 100, 'pen', true, true)
  expect(end.slice(0, 2)).toEqual([101, 103])
  expect(end[2]).toBeLessThan(1)
  expect(end[2]).toBeGreaterThan(0.6)
})

it('高平滑抑制慢速小抖动，快划保持跟手，掌触按面积区分', () => {
  const slow: Point = [3, 0, 1],
    fast: Point = [90, 0, 1],
    plain: Point = [3, 0, 1]
  inkSample(slow, [0, 0, 1], 9, 0.4, 95, 'pen', true, false)
  inkSample(fast, [0, 0, 1], 9, 0.4, 95, 'pen', true, false)
  inkSample(plain, [0, 0, 1], 9, 0.4, 0, 'pen', true, false)
  expect(slow[0]).toBeLessThan(2)
  expect(fast[0]).toBeGreaterThan(82)
  expect(plain[0]).toBe(3)
  expect(isPalm(13, 21)).toBe(false)
  expect(isPalm(35, 28)).toBe(true)
  expect(isPalm(16, 55)).toBe(true)
})

it('套索能跨选长直线，整组旋转只调整位置，保留压力和笔宽并保持在页面内', () => {
  const selected = lasso(
    [stroke],
    [
      [100, 200, 1],
      [140, 200, 1],
      [140, 350, 1],
      [100, 350, 1],
    ],
  )
  expect(selected).toEqual([stroke])
  const rotated = rotateInk(selected, 90)
  const { left, right, top, bottom } = bounds(rotated)
  expect(left).toBeCloseTo(500)
  expect(right).toBeCloseTo(500)
  expect(top).toBeCloseTo(0)
  expect(bottom).toBeCloseTo(600)
  expect(rotated[0].points.map((p) => p[2])).toEqual([0.4, 1.5])
  expect(rotated[0].width).toBe(5)
  expect(stroke.points[0]).toEqual([0, 300, 0.4])
  const mixed = [stroke, { ...stroke, text: '文字' }]
  expect(rotateInk(mixed, 45)).toBe(mixed)
  const locked = { ...stroke, locked: true }
  expect(eraseAt([stroke, locked], [200, 300, 1], 15, false)).toHaveLength(3)
  expect(eraseAt([stroke, locked], [200, 300, 1], 15, true)).toEqual([locked])
})

it('纸张模板通过校验并在重新打开、添加和复制页面时保留，新增空页不复用底图', () => {
  const guide = { fill: '#fff7e4', rule: '#0055AA', spacing: 60, strength: 33 }
  expect(validGuide(guide)).toBe(true)
  expect(validGuide({ ...guide, spacing: 0 })).toBe(false)
  expect(validGuide({ ...guide, strength: 81 })).toBe(false)
  expect(validGuide({ ...guide, rule: 'not-a-color' })).toBe(false)
  const blank = { paper: 2, tint: 1, portrait: false }
  const saved = { ...blank, guide, photo: { src: 'test', x: 0, y: 0, w: 400, h: 300 } }
  const state = { ink: [stroke], sheets: initialSheets([stroke], [saved], blank), page: 0 }
  expect(state.sheets[0]).toEqual(saved)
  for (const action of ['duplicate', 'insert', 'append'] as const) {
    const { sheets } = arrange(state, action)
    expect(sheets[1].guide).toEqual(guide)
    expect(sheets[1].photo).toEqual(action === 'duplicate' ? saved.photo : undefined)
  }
})
