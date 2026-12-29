import { describe, it, expect } from 'vitest'
import { attachPen, inkRecord, markerAxis, type InkBase } from '../src/margin-anchor'
import { applyEraser, none, savedTargets, eraseSaved } from '../src/margin-erase'
import type { Book, Mark } from '../src/library'
import { touches, type Stroke } from '../src/notes/ink'
import { eraserButton } from '../src/notes/ink-dynamics'

const base: InkBase = {
  at: { chapter: 0, ratio: 0, percent: 0 },
  offset: 5,
  quote: '山海经',
  x: 50,
  y: 20,
  label: '第一章',
}
const next = { ...base, x: 150, y: 220, offset: 35, quote: '在水之湄' }
const line: Stroke = {
  points: [
    [60, 25, 1],
    [100, 25, 1],
  ],
  color: '#38373a',
  width: 2.1,
  marker: false,
}
const extra: Stroke = {
  ...line,
  points: [
    [160, 225, 1],
    [190, 225, 1],
  ],
}
const mark = inkRecord(
  base,
  [
    { ...line, margin: attachPen(base, undefined, 60, 25) },
    { ...extra, margin: attachPen(next, line, 160, 225) },
  ],
  100,
)
const boxes = [{ left: 50, top: 20 } as DOMRect]
const pin = {
  mark,
  chapter: 0,
  rects: boxes,
  top: 0,
  inkRects: [boxes, [{ left: 120, top: 210 } as DOMRect]],
}
const book = { marks: [mark] } as Book
describe('原页笔迹', () => {
  it('橡皮扫过两次采样之间的细线和孤立墨点，不误擦相邻的笔画', () => {
    expect(touches(line, [80, 60, 1], [80, 0, 1])).toBe(true)
    expect(touches(line, [120, 25, 1], [40, 25, 1])).toBe(true)
    expect(touches(line, [120, 43, 1], [40, 43, 1])).toBe(false)
    expect(touches(line, [124, 12, 1], [88, -24, 1])).toBe(false)
    const dot: Stroke = { ...line, points: [[78, 27, 1]] }
    expect(touches(dot, [20, 27, 1], [130, 27, 1])).toBe(true)
    expect(touches(dot, [78, 37, 1], undefined, 8)).toBe(false)
    expect(touches(dot, [78, 37, 1], undefined, 12)).toBe(true)
  })

  it('擦除已保存的钢笔线和换行后的荧光笔，只命中手势经过的位置', () => {
    const targets = savedTargets([pin])
    const hit = eraseSaved(none, targets, [80, 75, 1], [80, 0, 1])
    expect([...hit.get(mark)!]).toEqual([0])
    const marker = {
      ...mark,
      ink: [{ ...mark.ink![0], marker: true, margin: { ...mark.ink![0].margin!, span: '山海经' } }],
    }
    const bands = [
      { left: 120, right: 270, top: 60, bottom: 80 },
      { left: 20, right: 90, top: 90, bottom: 110 },
    ] as DOMRect[]
    const highlight = savedTargets([{ ...pin, mark: marker, inkRects: [bands] }])
    expect(eraseSaved(none, highlight, [50, 130, 1], [50, 70, 1]).get(marker)?.has(0)).toBe(true)
    expect(eraseSaved(none, highlight, [142, 126, 1], [62, 50, 1])).toBe(none)
  })

  it('侧键可关闭，翻转笔尾不受该开关影响，鼠标右键不能误擦', () => {
    const pen = { pointerType: 'pen', button: 2, buttons: 2 }
    expect(eraserButton(pen, true)).toBe(true)
    expect(eraserButton(pen, false)).toBe(false)
    expect(eraserButton({ ...pen, button: 0, buttons: 3 }, true)).toBe(true)
    expect(eraserButton({ ...pen, button: 5, buttons: 0 }, false)).toBe(true)
    expect(eraserButton({ ...pen, button: 0, buttons: 32 }, false)).toBe(true)
    expect(eraserButton({ ...pen, pointerType: 'mouse' }, true)).toBe(false)
  })

  it('只吸附直线荧光笔，圈画保留原笔形', () => {
    expect(markerAxis(line)).toBeUndefined()
    expect(markerAxis({ ...line, marker: true })).toBe('x')
    expect(
      markerAxis({
        ...line,
        marker: true,
        points: [
          [1, 2, 1],
          [40, 30, 1],
          [96, 3, 1],
        ],
      }),
    ).toBeUndefined()
  })
  it('笔迹重排后在新位置擦除，原版和其他笔画保留', () => {
    const targets = savedTargets([pin])
    expect(eraseSaved(none, targets, [170, 225, 1])).toBe(none)
    const removed = eraseSaved(none, targets, [140, 215, 1])
    const current = applyEraser(book, removed, 110)
    expect(current.marks![0].ink).toEqual([mark.ink![0]])
    expect(mark.ink).toHaveLength(2)
    expect(current.marks![0].modifiedAt).toBe(110)
    expect(applyEraser(book, none, 110)).toBe(book)
    const second = applyEraser(book, new Map([[mark, new Set([0])]]), 140)
    expect(second.marks![0]).toMatchObject({
      quote: next.quote,
      offset: next.offset,
      at: { textOffset: next.offset },
    })
  })
  it('擦完纯笔迹移进最近删除，文字图片和分组不能被连带删除', () => {
    const all = new Map([[mark, new Set([0, 1])]])
    expect(applyEraser(book, all, 120).trash![0].mark).toBe(mark)
    for (const fields of [{ note: '一切如常' }, { photos: ['pic'] }, { folder: '日记' }]) {
      const info: Mark = { ...mark, ...fields }
      const current = applyEraser({ ...book, marks: [info] }, all, 121)
      expect(current.marks![0]).toMatchObject(fields)
      expect(current.marks![0].marginInk).toBeUndefined()
      expect(current.trash).toHaveLength(0)
    }
  })
  it('不覆盖同步后修改或删除的笔迹，锁定笔迹和其他页面不参与擦除', () => {
    const all = new Map([[mark, new Set([1])]])
    expect(() => applyEraser({ ...book, marks: [{ ...mark, modifiedAt: 135 }] }, all, 150)).toThrow(
      /笔迹已更新/,
    )
    expect(() => applyEraser({ ...book, marks: [] }, all, 150)).toThrow()
    const modified = {
      ...pin,
      mark: {
        ...mark,
        ink: [
          { ...line, locked: true },
          { ...extra, sheet: 1 },
        ],
      },
    }
    expect(savedTargets([modified])).toHaveLength(0)
  })
})
