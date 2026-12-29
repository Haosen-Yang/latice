// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, Mark } from '../src/library'
import { inkRecord, type InkBase } from '../src/margin-anchor'
import { MarginDraft } from '../src/margin-draft'
import { applyEraser, erasePending, eraseSaved, none, savedTargets } from '../src/margin-erase'
import { touches, type Point, type Stroke } from '../src/notes/ink'
import { eraserButton } from '../src/notes/ink-dynamics'

const base: InkBase = {
  at: { chapter: 0, ratio: 0, percent: 0 },
  x: 20,
  y: 45,
  label: '第一章',
  quote: '远山',
  offset: 11,
}
const key = 'latice-margin-book'
function line(index: number, n = 4): Stroke {
  return {
    color: '#333333',
    width: 2.1,
    marker: index % 7 === 0,
    points: Array.from({ length: n }, (_, i) => [25 + i * 2, 65 + index * 2, 1 - i / (n + 1)]),
    margin: { offset: base.offset, quote: base.quote, dx: -base.x, dy: -base.y },
  }
}
const mark = inkRecord(base, [line(1), line(2), line(3)], 10)
const book = { marks: [mark] } as Book
const mask = new Map([[mark, new Set([0, 2])]])
const journal = () => new MarginDraft(localStorage, key)
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('触控笔侧键和笔尾', () => {
  it('仅在笔尖落下且系统按钮缺失时查原生工具，侧键开关不影响笔尾', () => {
    const stylusButton = vi.fn(() => 1)
    vi.stubGlobal('LaticeReading', { stylusButton })
    const down = {
      type: 'pointerdown',
      pointerType: 'pen',
      button: 0,
      buttons: 1,
      clientX: innerWidth / 2,
      clientY: innerHeight / 4,
      timeStamp: 264.5,
    }
    expect(eraserButton({ ...down, pointerType: 'mouse' }, true)).toBe(false)
    expect(eraserButton({ ...down, pointerType: 'touch' }, true)).toBe(false)
    expect(eraserButton({ ...down, type: 'pointermove' }, true)).toBe(false)
    expect(eraserButton({ ...down, type: 'pointerup' }, true)).toBe(false)
    expect(eraserButton({ ...down, button: 2 }, false)).toBe(false)
    expect(eraserButton({ ...down, buttons: 32 }, false)).toBe(true)
    expect(stylusButton).not.toHaveBeenCalled()
    expect(eraserButton(down, false)).toBe(false)
    expect(stylusButton).toHaveBeenCalledExactlyOnceWith(0.5, 0.25, performance.timeOrigin + 264.5)
    expect(eraserButton(down, true)).toBe(true)
    stylusButton.mockReturnValue(2)
    expect(eraserButton(down, false)).toBe(true)
    stylusButton.mockReturnValue(0)
    expect(eraserButton(down, true)).toBe(false)
  })
})

describe('原页手写的中断恢复', () => {
  it('识别旧版单条笔记草稿，不二次缩放笔迹', () => {
    localStorage.setItem(key, JSON.stringify(mark))
    const restored = journal()
    expect(restored.restore(book)?.record).toEqual(mark)
    restored.clear()
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('只擦不写也能恢复原操作，保留其他笔画和新版书签', () => {
    journal().write({ stamp: 20, lines: [] }, mask)
    const latest = structuredClone(book)
    const restored = journal().restore(latest)!
    expect(restored.record).toBeUndefined()
    expect(restored.changed).toBe(false)
    expect(restored.erased.get(latest.marks![0])).toEqual(new Set([0, 2]))
    const result = applyEraser(latest, restored.erased, restored.stamp)
    expect(result.marks![0].ink).toEqual([mark.ink![1]])
    // Crash between IndexedDB success and journal cleanup must be idempotent.
    expect(journal().restore(result)).toMatchObject({ changed: false, erased: new Map() })
  })

  it('去掉第一笔后返回到保留的词句，预览与手写坐标不漂移', () => {
    const last = { ...line(12), margin: { offset: 36, quote: '春水', dx: -43, dy: -98 } }
    journal().write({ stamp: 80, base, lines: [last] }, none)
    const record = journal().restore(book)!.record!
    expect(record).toMatchObject({ offset: 36, quote: '春水', at: { textOffset: 36 } })
    const layout = record.marginInk!
    const [x, y] = record.ink![0].points[0]
    expect(43 + layout.dx + x * layout.scale).toBeCloseTo(last.points[0][0])
    expect(98 + layout.dy + y * layout.scale).toBeCloseTo(last.points[0][1])
  })

  it('有冲突时保留新增笔迹，不把旧橡皮位置套用到新版本', () => {
    const lines = [line(23), line(44)]
    journal().write({ stamp: 50, base, lines }, mask)
    for (const original of [
      { ...mark, modifiedAt: 11 },
      { ...mark, ink: [...mark.ink!].reverse() },
    ]) {
      const restored = journal().restore({ ...book, marks: [original] })!
      expect(restored.changed).toBe(true)
      expect(restored.erased.size).toBe(0)
      expect(restored.record).toEqual(inkRecord(base, lines, 50))
    }
  })

  it('长笔画只封存一次，批量撤销与重做复用已有轨迹，清理不影响其他书', () => {
    const work = journal()
    const lines: Stroke[] = []
    const persist = vi.spyOn(Storage.prototype, 'setItem')
    for (let i = 0; i < 144; i++) {
      lines.push(line(i, 50))
      work.write({ stamp: 30, base, lines }, none)
    }
    const writes = persist.mock.calls.reduce((s, [, value]) => s + value.length, 0)
    expect(writes).toBeLessThan(6 * JSON.stringify(lines).length)
    expect(localStorage.getItem(key)!.length).toBeLessThan(4096)
    const kept = lines.filter((_, i) => i % 3 !== 0)
    for (const visible of [kept, lines, kept]) {
      work.write({ stamp: 30, base, lines: visible }, mask)
      const snapshot = journal().restore(book)!
      expect(snapshot.record).toEqual(inkRecord(base, visible, 30))
      expect(snapshot.erased).toEqual(mask)
    }
    const other = new MarginDraft(localStorage, key + '-other')
    other.write({ stamp: 30, base, lines: [line(52)] }, none)
    work.write({ stamp: 30, base, lines: [] }, none)
    expect(Object.keys(localStorage)).toEqual([key + '-other'])
  })

  it('分块写入后索引遇到配额限制，前次草稿可读、无多余数据块，随后能重试', () => {
    const lines = Array.from({ length: 8 }, (_, i) => line(i))
    const work = journal()
    work.write({ stamp: 30, base, lines: lines.slice(0, 7) }, none)
    const persist = Storage.prototype.setItem
    const trap = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((k, value) => {
      if (k === key) throw new DOMException('full', 'QuotaExceededError')
      persist.call(localStorage, k, value)
    })
    expect(() => work.write({ stamp: 30, base, lines }, mask)).toThrow('full')
    expect(Object.keys(localStorage)).toEqual([key])
    expect(journal().restore(book)?.record?.ink).toHaveLength(7)
    trap.mockRestore()
    work.write({ stamp: 30, base, lines }, mask)
    expect(journal().restore(book)?.record?.ink).toHaveLength(8)
    work.clear()
    expect(localStorage.length).toBe(0)
  })

  it('分块清理途中退出后不会恢复已经删除的草稿，也不会留下孤立笔迹', () => {
    const work = journal()
    for (const size of [1, 8, 16, 24, 32])
      work.write({ stamp: 30, base, lines: Array.from({ length: size }, (_, i) => line(i)) }, none)
    const remove = Storage.prototype.removeItem
    const trap = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((k) => {
      if (k.endsWith(':1')) throw Error('interrupted')
      remove.call(localStorage, k)
    })
    expect(() => work.clear()).toThrow('interrupted')
    trap.mockRestore()
    const restored = journal()
    expect(restored.restore(book)).toMatchObject({ record: undefined, erased: new Map() })
    restored.clear()
    expect(localStorage.length).toBe(0)
  })

  it('配额耗尽后手动保存，清除旧版本，避免重开时出现一份残缺的副本', () => {
    const work = journal()
    const lines = Array.from({ length: 8 }, (_, i) => line(i))
    work.write({ stamp: 30, base, lines: lines.slice(0, 7) }, none)
    work.write({ stamp: 30, base, lines }, none)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => work.write({ stamp: 30, base, lines: [...lines, line(22)] }, none)).toThrow('full')
    expect(journal().restore(book)?.record?.ink).toHaveLength(8)
    work.clear()
    expect(journal().restore(book)).toBeUndefined()
    expect(localStorage.length).toBe(0)
  })

  it('封存后、发布索引前进程退出，恢复前一版并清理未引用的数据块', () => {
    const work = journal()
    const lines = Array.from({ length: 8 }, (_, i) => line(i))
    work.write({ stamp: 30, base, lines: lines.slice(0, 7) }, none)
    const old = localStorage.getItem(key)!
    work.write({ stamp: 30, base, lines }, none)
    localStorage.setItem(key, old)
    const next = journal()
    expect(next.restore(book)?.record?.ink).toHaveLength(7)
    next.clear()
    expect(localStorage.length).toBe(0)
  })

  it('不覆盖也不删除另一窗口的新草稿', () => {
    const work = journal()
    work.write({ stamp: 30, base, lines: [line(4)] }, none)
    const updated = JSON.stringify({ ...mark, modifiedAt: 200 })
    localStorage.setItem(key, updated)
    expect(() => work.write({ stamp: 30, base, lines: [line(5)] }, none)).toThrow()
    work.clear()
    expect(localStorage.getItem(key)).toBe(updated)
  })
})

describe('原页橡皮的快速路径', () => {
  it('非命中笔迹沿用原数组，快速擦过保留锁定和文字图层', () => {
    const lines = [line(0), { ...line(1), locked: true }, { ...line(2), text: '字' }, line(3)]
    expect(erasePending(lines, [300, 40, 1])).toBe(lines)
    expect(erasePending(lines, [27, 120, 1], [27, 0, 1])).toEqual(lines.slice(1, 3))
  })

  it('笔记纸与屏幕坐标的命中范围保持一致，含高亮、缩放和负偏移', () => {
    const s = line(7, 20)
    for (const scale of [0.2, 0.75, 1, 2, 5]) {
      const saved: Mark = { ...mark, marginInk: { dx: -12, dy: 36, scale }, ink: [s] }
      const targets = savedTargets([
        { chapter: 0, mark: saved, rects: [{ left: 42, top: -13 } as DOMRect], top: 0 },
      ])
      const projected: Stroke = {
        ...s,
        width: scale * s.width,
        points: s.points.map(([x, y, p]) => [x * scale + 30, y * scale + 23, p]),
      }
      for (let i = 0; i < 28; i++) {
        const point: Point = [i * 12, i * 15, 1]
        const from: Point = [i * 12 + 40, i * 15 - 40, 1]
        expect(eraseSaved(none, targets, point, from).size > 0).toBe(touches(projected, point, from))
      }
    }
  })
})
