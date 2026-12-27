import { expect, it } from 'vitest'
import { heldShape } from '../src/notes/ink-shapes'
import { shapePoints, transform, eraseAt, lasso } from '../src/notes/ink-edit'
import { validMark } from '../src/notes/backup'
import type { Stroke, Point } from '../src/notes/ink'

it('停笔识别直线、矩形、圆和箭头，不规整短笔和非图形笔迹', () => {
  const start: Point = [100, 715, 1],
    end: Point = [350, 965, 1]
  for (const type of ['line', 'rectangle', 'ellipse', 'arrow'] as const) {
    const path = shapePoints(type, start, end, 1400)
    expect(heldShape(path, 1400, 50)?.type).toBe(type)
  }
  expect(heldShape([start, [150, 717, 0.8], [210, 711, 0.9], [256, 719, 1]], 1400, 50)?.points[1][1]).toBe(
    start[1],
  )
  expect(heldShape([start, [115, 710, 0.9]], 1400, 50)).toBeUndefined()
  expect(heldShape([start, [145, 902, 1], [316, 700, 0.8], end], 1400, 50)).toBeUndefined()
})
it('移动文字保留文本、字形布局及备份，局部擦不破坏文字', () => {
  const box: Stroke = {
    text: 'Hello\n世界',
    textLines: ['Hello', '世界'],
    points: [
      [200, 330, 1],
      [500, 590, 1],
    ],
    width: 4,
    color: '#444444',
    marker: false,
    portrait: true,
  }
  const mark = {
    id: 3,
    label: '笔迹',
    note: '',
    quote: '',
    at: { chapter: 0, ratio: 0, percent: 0 },
    ink: [box],
  }
  expect(lasso(mark.ink, [[390, 390, 1]])).toEqual([box])
  expect(eraseAt(mark.ink, [300, 400, 1], 150, false)).toBe(mark.ink)
  expect(validMark({ ...mark, ink: transform(mark.ink, 100, 100, 1.5) })).toBe(true)
  expect(validMark({ ...mark, ink: [{ ...box, textLines: ['坏数据'] }] })).toBe(false)
  expect(validMark({ ...mark, ink: [{ ...box, textLines: undefined }] })).toBe(false)
})
