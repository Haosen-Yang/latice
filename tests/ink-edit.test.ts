import { describe, it, expect } from 'vitest'
import { eraseAt, bounds, lasso, sheetAt, sheetCount, shapePoints, transform } from '../src/notes/ink-edit'
import { sheetHeight, type Stroke } from '../src/notes/ink'
import { validMark } from '../src/notes/backup'
import { tapDirection } from '../src/page-turn'

const line: Stroke = {
  color: '#121314',
  marker: false,
  width: 4,
  points: [
    [0, 35, 0.5],
    [200, 35, 1.5],
  ],
}
const page: Stroke = {
  ...line,
  portrait: true,
  sheet: 1,
  paper: 6,
  tint: 1,
  points: [
    [30, 710, 1],
    [240, 960, 1],
  ],
}
describe('笔迹与纸张', () => {
  it('局部橡皮截断两个采样点之间的线段，保留压感和纸张', () => {
    const lines = [{ ...page, points: line.points }]
    expect(eraseAt(lines, [400, 340, 1], 18, false)).toBe(lines)
    expect(eraseAt(lines, [100, 35, 1], 18, true)).toEqual([])
    const cut = eraseAt(lines, [100, 35, 1], 18, false)
    expect(cut).toHaveLength(2)
    expect(cut[0].points.at(-1)).toEqual([80, 35, 0.9])
    expect(cut[1].points[0]).toEqual([120, 35, 1.1])
    expect(cut[1].paper).toBe(6)
    expect(eraseAt([line], [0, 35, 1], 300, false)).toEqual([])
    expect(eraseAt([line], [0, 35, 1], 20, false)[0].points[0][0]).toBeCloseTo(22)
  })
  it('在竖版纸下半部绘制图形，选择、缩放和移动均限制在纸内', () => {
    const rect = shapePoints('rectangle', [20, 650, 1], [260, 1000, 1], 1400)
    expect(lasso([line, page], rect)).toEqual([page])
    const moved = transform([page], 2000, 2000, 1.5)
    expect(bounds(moved)).toMatchObject({ right: 1000, bottom: 1400 })
    expect(bounds([page]).top).toBe(710)
    expect(transform([line], -500, 1000)[0].points[0]).toEqual([0, 600, 0.5])
    expect(shapePoints('ellipse', [0, 30, 1], [120, 90, 1])).toHaveLength(81)
    expect(shapePoints('arrow', [0, 30, 1], [120, 90, 1])).toHaveLength(5)
  })
  it('旧版手写保留横纸，新版纸张校验页码和模板编号', () => {
    const ink = [line, page]
    expect(sheetCount(ink)).toBe(2)
    expect(sheetHeight(sheetAt(ink, 0))).toBe(600)
    expect(sheetHeight(sheetAt(ink, 1))).toBe(1400)
    const mark = {
      id: 2,
      label: '笔迹',
      note: '',
      quote: '',
      at: { chapter: 0, ratio: 0, percent: 0 },
      ink,
    }
    expect(validMark(mark)).toBe(true)
    for (const invalid of [{ sheet: 1000 }, { tint: -1 }, { paper: 999 }, { portrait: 'true' }]) {
      expect(validMark({ ...mark, ink: [{ ...page, ...invalid }] } as typeof mark)).toBe(false)
    }
  })
})
describe('手机阅读触控', () => {
  it('书页宽度等分为上一页、阅读菜单、下一页', () => {
    for (const x of [0, 0.05, 0.2, 0.33]) expect(tapDirection(x)).toBe(-1)
    for (const x of [1 / 3, 0.5, 2 / 3]) expect(tapDirection(x)).toBe(0)
    for (const x of [0.67, 0.8, 0.95, 1]) expect(tapDirection(x)).toBe(1)
  })
})
