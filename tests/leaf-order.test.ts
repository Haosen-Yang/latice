import { describe, expect, it } from 'vitest'
import { arrange, initialSheets } from '../src/notes/leaf-order'
import { sheetCount, eraseAt } from '../src/notes/ink-edit'
import type { InkSheet, Stroke } from '../src/notes/ink'
import { validMark } from '../src/notes/backup'
const blank = { paper: 6, tint: 2, portrait: true }
const stroke: Stroke = {
  points: [
    [50, 50, 1],
    [60, 50, 0.7],
  ],
  width: 3,
  color: '#112244',
  marker: false,
  portrait: true,
  paper: 3,
}
const empty = {
  id: 1,
  label: '笔记',
  note: '',
  quote: '',
  at: { chapter: 0, ratio: 0, percent: 0 },
}
describe('手写纸张与笔迹', () => {
  it('还原旧笔记的纸张，保留没有笔迹的页', () => {
    const sheets = initialSheets([stroke], [blank, blank], blank)
    expect(sheets[0]).toEqual({ paper: 3, tint: 0, portrait: true })
    expect(sheetCount([stroke], sheets)).toBe(2)
    expect(validMark({ ...empty, sheets, ink: [stroke] })).toBe(true)
    expect(validMark({ ...empty, sheets: [{ ...blank, paper: -1 }] })).toBe(false)
  })
  it('换序、复制和删除不改变旧笔迹，空白页随序号移动', () => {
    const sheets: InkSheet[] = [{ ...blank, paper: 3 }, blank]
    const original = { sheets, ink: [stroke], page: 0 }
    const moved = arrange(original, 'later')
    const duplicate = arrange(moved, 'duplicate')
    expect(duplicate.ink.map((s) => s.sheet)).toEqual([1, 2])
    expect(duplicate.sheets.map((s) => s.paper)).toEqual([6, 3, 3])
    const after = arrange(duplicate, 'remove')
    expect(after.ink).toEqual(moved.ink)
    expect(stroke.sheet).toBeUndefined()
    expect(eraseAt(original.ink, [800, 800, 1], 7, false)).toBe(original.ink)
    expect(eraseAt(original.ink, [55, 50, 1], 7, true)).toEqual([])
  })
  it('超过 100 页的纸张可复制和备份，最多 1000 页，最后一页不可删除', () => {
    const state = { sheets: [blank], ink: [], page: 0 }
    expect(arrange(state, 'remove')).toEqual(state)
    expect(arrange({ ...state, sheets: Array(100).fill(blank) }, 'insert').sheets.length).toEqual(101)
    const whole = arrange(
      {
        sheets: Array(999).fill(blank),
        ink: [{ ...stroke, sheet: 998 }],
        page: 998,
      },
      'duplicate',
    )
    expect(whole.sheets).toHaveLength(1000)
    expect(whole.ink[1].sheet).toBe(999)
    expect(validMark({ ...empty, ink: whole.ink, sheets: whole.sheets })).toBe(true)
    expect(arrange(whole, 'append').sheets.length).toEqual(1000)
  })
})
