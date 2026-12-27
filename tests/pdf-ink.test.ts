import { describe, expect, it } from 'vitest'
import type { Book } from '../src/library'
import { height, width, type Stroke } from '../src/notes/ink'
import { pageInk, projected, withPageInk } from '../src/pdf/ink'

const page: Book = { id: 'book', title: '两页文档', format: 'PDF', added: 0 }
const point: Stroke = { color: '#202226', marker: false, points: [[width / 2, height / 2, 0.75]], width: 3 }
const marker: Stroke = { ...point, marker: true, color: '#ffb100' }

describe('PDF 原页批注', () => {
  it('在不同长宽比的页面上保持相对位置和笔压', () => {
    expect(projected(point, 1.5).points[0]).toEqual([500, 750, 0.75])
    expect(projected(point, 0.6).points[0]).toEqual([500, 300, 0.75])
    expect(point.points[0]).toEqual([500, 300, 0.75])
  })
  it('按页写入，不覆盖其他页，也不留下空白图层', () => {
    const first = withPageInk(page, 0, 2, [], [point])
    const both = withPageInk(first, 1, 2, [], [marker])
    const cleared = withPageInk(both, 0, 2, [point], [])
    expect(pageInk(cleared, 0)).toEqual([])
    expect(pageInk(cleared, 1)).toEqual([marker])
    expect(cleared.marks).toHaveLength(1)
    expect(first.marks?.[0].ink).toEqual([point])
  })
  it('合并导入后的同页笔迹，整页擦除时保留已有文字', () => {
    const data = withPageInk(page, 0, 2, [], [point])
    const original = data.marks![0]
    const imported = {
      ...data,
      marks: [original, { ...original, id: original.id + 1, note: '图注', ink: [marker] }],
    }
    const merged = withPageInk(imported, 0, 2, [point, marker], [point])
    expect(pageInk(merged, 0)).toEqual([point])
    const cleared = withPageInk(merged, 0, 2, [point], [])
    expect(cleared.marks?.map((m) => m.note)).toEqual(['图注'])
    expect(cleared.marks?.[0].ink).toBeUndefined()
    expect(cleared.marks?.[0].pdfInk).toBeUndefined()
  })
  it('拒绝覆盖另一窗口已更新的同页批注', () => {
    const first = withPageInk(page, 0, 2, [], [point])
    expect(() => withPageInk(first, 0, 2, [], [marker])).toThrow('另一窗口')
  })
})
