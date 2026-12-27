import { describe, expect, it } from 'vitest'
import type { Book, Mark } from '../src/library'
import { pressureRange, calibrated, finishNib, handNearNib } from '../src/notes/ink-dynamics'
import { alignPicked, mergePick } from '../src/notes/ink-edit'
import { inkFrame, cropToWindow, cropPixels } from '../src/notes/ink-crop'
import { width, type Stroke, type Point } from '../src/notes/ink'
import { keyboardFormat, formatText } from '../src/notes/writingText'
import { linkIndex, nearbyNotes } from '../src/notes/link-index'
import { reviewText } from '../src/notes/review'

const stroke = (x: number, y: number): Stroke => ({
  points: [
    [x, y, 0.5],
    [x + 20, y + 10, 1],
  ],
  width: 3,
  marker: false,
  color: '#232121',
})

describe('手写与局部导出', () => {
  it('忽略恒定压感、极端单点和松笔的零值', () => {
    expect(pressureRange(Array(60).fill(0.5))).toBeUndefined()
    const samples = [0, 1, NaN, 0.01, ...Array(20).fill(0.18), ...Array(20).fill(0.74)]
    const range = pressureRange(samples)
    expect(range).toEqual({ soft: 0.18, firm: 0.74 })
    expect(calibrated(0.46, range)).toBeCloseTo(0.5)
    expect(calibrated(0, range)).toBe(0)
    expect(calibrated(1, range)).toBe(1)
  })
  it('笔尖自然提起时不重复收锋，稀疏采样仍然保留重落笔', () => {
    const path: Point[] = [
      [120, 658, 0.64],
      [278, 340, 0.73],
      [418, 667, 1.02],
      [420, 672, 0.84],
    ]
    const written = finishNib(path, 0.32, 55, true)
    expect(written.at(-1)![2]).toBe(0.84)
    expect(written[2][2]).toBe(1.02)
    expect(written.at(-1)![2]).toBeGreaterThan(written[0][2])
    const short = finishNib(path.slice(0, 3), 0.32, 55, true)
    expect(short[2][2]).toBeGreaterThan(0.94)
    expect(short[2][2]).toBeLessThanOrEqual(1.02)
  })
  it('提按收锋保留折角、点和原始位置', () => {
    const path: Point[] = [
      [0, 0, 1],
      [5, 0.7, 1],
      [10, 0, 1],
      [10, 10, 1],
      [8, 10, 1],
    ]
    const points = finishNib(path, 1, 88, true)
    expect(points[1][1]).toBeLessThan(0.7)
    expect(points[2]).toEqual(path[2])
    expect(points[3].slice(0, 2)).toEqual(path[3].slice(0, 2))
    expect(points.at(-1)![2]).toBeLessThan(0.7)
    expect(path[4][2]).toBe(1)
    const dot: Point[] = [[0, 0, 1]]
    expect(finishNib(dot, 3, 80, true)).toBe(dot)
  })
  it('刚落笔的附近拒绝掌缘，保持普通指尖和过期悬停可用', () => {
    const finger = { width: 18, height: 15, clientX: 20, clientY: 80, timeStamp: 450 }
    const pen = { x: 50, y: 50, at: 120 }
    expect(handNearNib(finger, pen)).toBe(true)
    expect(handNearNib({ ...finger, width: 12 }, pen)).toBe(false)
    expect(handNearNib({ ...finger, timeStamp: 2000 }, pen)).toBe(false)
  })
  it('多选保持层序，分布时不修改原对象，锁定项不受影响', () => {
    const a = stroke(200, 0),
      b = stroke(0, 80),
      c = stroke(50, 24),
      d = { ...stroke(100, 11), locked: true }
    const picks = mergePick([a, b, c, d], [b], [c, a, d], true)
    expect(picks).toEqual([a, b, c])
    expect(mergePick(picks, picks, [b], true)).toEqual([a, c])
    expect(alignPicked(picks, 'across')[2].points[0]).toEqual([100, 24, 0.5])
    expect(alignPicked(picks, 'middle').map((line) => line.points[0][1])).toEqual([40, 40, 40])
    expect(c.points[0]).toEqual([50, 24, 0.5])
  })
  it('缩放后的视图精确反算到纸面，导出尺寸受限，选区有笔锋边距', () => {
    const page = { paper: 0, tint: 0, portrait: true }
    const pane = cropToWindow(
      { left: -50, top: -120, width: 500, height: 800, right: 450, bottom: 680 },
      { left: 0, right: 300, top: 0, bottom: 400 },
      1600,
    )
    expect(pane).toEqual({ x: width * 0.1, y: 240, w: width * 0.6, h: 800 })
    expect(inkFrame('screen', [], page, 1600, pane)).toEqual(pane)
    const frame = inkFrame('selection', [stroke(80, 90)], page, 1600, pane)
    expect(frame).toEqual({ x: 66, y: 76, w: 48, h: 38 })
    expect(cropPixels({ x: 0, y: 0, w: 100000, h: 200000 }, 3000)).toEqual({ width: 1500, height: 3000 })
  })
})
describe('图文编辑与关联复习', () => {
  it('键盘保持普通 Tab 导航和中文候选框，清单支持缩进与勾选', () => {
    const task = '- [ ] 读完本章'
    const event = { key: 'Tab', ctrlKey: false, metaKey: false } as KeyboardEvent
    expect(keyboardFormat(event, '随手记', 1, 1)).toBeUndefined()
    expect(keyboardFormat({ ...event, isComposing: true } as KeyboardEvent, task, 1, 1)).toBeUndefined()
    expect(keyboardFormat(event, task, 1, 1)).toBe('indent')
    const indented = formatText(task, task.length, task.length, 'indent')
    expect(indented.insert).toBe('  ' + task)
    expect(indented.end).toBe(task.length + 2)
    expect(formatText(indented.insert, 2, 2, 'outdent').insert).toBe(task)
    expect(formatText(task, 3, 3, 'complete').insert).toBe('- [x] 读完本章')
  })
  it('双向关联优先直接相邻，跨书两步内去重，忽略失效引用', () => {
    const mark = (id: number, links: number[]): Mark => ({
      id,
      links: links.map((i) => ({ bookId: 'b', id: i })),
      at: { chapter: 0, ratio: 0, percent: 0 },
      label: '',
      note: '',
      quote: '',
    })
    const books: Book[] = [
      { id: 'a', title: '随手记', added: 0, format: '笔记', marks: [mark(1, [2, 1, 2, 7])] },
      {
        id: 'b',
        title: '译注',
        added: 1,
        format: 'PDF',
        marks: [mark(1, [2]), mark(2, [1, 3]), mark(3, [4]), mark(4, [])],
      },
    ]
    const nodes = linkIndex(books)
    expect(nearbyNotes(nodes, 'a/1').map((n) => n.key)).toEqual(['a/1', 'b/2', 'b/1', 'b/3'])
    expect(nearbyNotes(nodes, 'b/1', 1).map((n) => n.key)).toEqual(['b/1', 'a/1', 'b/2'])
  })
  it('带标题的问答卡和多空题不泄露答案，普通高亮保持原含义', () => {
    const base = { hasTitle: true, quote: '原文' }
    const test = reviewText({ ...base, note: '精卫填海\n## 填空题\n\n==精卫==原是==炎帝==之女。' })
    expect(test).toEqual({
      front: '（　　）原是（　　）之女。',
      answer: '==精卫==原是==炎帝==之女。',
      source: '原文',
    })
    expect(reviewText({ ...base, note: '笔记\n问：谁？\n答：精卫' }).front).toBe('谁？')
    expect(reviewText({ ...base, note: '笔记\n正文==词语==' }).front).toBe('原文')
  })
})
