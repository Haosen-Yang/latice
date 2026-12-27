import type { Book } from '../src/library'
import { smartMatches } from '../src/notes/smart'
import { rollPosition, nearby } from '../src/notes/roll'
import { sheetHeight } from '../src/notes/ink'
import { expect, it } from 'vitest'
import { atOffset, editRun, insertInRun, moveImage, textRuns } from '../src/notes/text-runs'
import { alongGuide, meetsGuide, transferSelection } from '../src/notes/ink-transfer'
import type { Stroke } from '../src/notes/ink'

it('text editing before, between and after photos keeps portable offsets in UTF-16', () => {
  const first = { note: '☕️。\n🐈。\n小石潭。', photos: ['a', 'b'], photoLines: [1, 2] }
  const runs = textRuns(first)
  expect(runs.map((r) => r.offset)).toEqual([0, 4, 8])
  expect(atOffset(runs, 5)).toBe(1)
  expect(editRun(first, runs, 1, '猫\n两只')).toEqual({
    note: '☕️。\n猫\n两只\n小石潭。',
    photoLines: [1, 3],
  })
  expect(editRun(first, runs, 0, '')).toEqual({ note: '🐈。\n小石潭。', photoLines: [0, 1] })
  expect(insertInRun(first, 1, 2, ['c'])).toEqual({
    note: '☕️。\n🐈\n。\n小石潭。',
    photos: ['a', 'c', 'b'],
    photoLines: [1, 2, 3],
  })
  expect(moveImage(first, 0, 3, 2)).toEqual({ photos: ['b', 'a'], photoLines: [2, 3] })
})
it('adjacent pictures leave an editable gap without adding arbitrary newlines', () => {
  const first = { note: '', photos: ['a', 'b'], photoLines: [0, 0] }
  const gaps = textRuns(first)
  expect(gaps).toHaveLength(3)
  expect(editRun(first, gaps, 1, '橘子')).toEqual({ note: '橘子', photoLines: [0, 1] })
  expect(insertInRun(first, 1, 0, ['c'])).toEqual({
    ...first,
    photos: ['a', 'c', 'b'],
    photoLines: [0, 0, 0],
  })
})

const page = { paper: 1, tint: 2, portrait: true }
const landscape = { paper: 4, tint: 1, portrait: false }
const stroke: Stroke = {
  width: 4,
  points: [
    [40, 500, 0.4],
    [780, 1340, 0.8],
  ],
  color: '#292920',
  marker: false,
  portrait: true,
}
const state = { page: 0, sheets: [page, landscape], ink: [stroke] }
it('cross-page transfers fit the destination without changing the source, honour locks, and can append', () => {
  const moved = transferSelection(state, [stroke], 1, false)!
  expect(moved.ink).toHaveLength(1)
  expect(moved.ink[0]).toMatchObject({ ...landscape, sheet: 1 })
  expect(moved.ink[0].points[1][1]).toBeCloseTo(600)
  expect(moved.ink[0].points[0][1]).toBeCloseTo(0)
  expect(stroke.points[1][1]).toBe(1340)
  const copy = transferSelection(state, [stroke], 2, true)!
  expect(copy.ink).toHaveLength(2)
  expect(copy.sheets).toHaveLength(3)
  expect(copy.ink[0]).toBe(stroke)
  expect(
    transferSelection({ ...state, ink: [stroke, { ...stroke, sheet: 1, locked: true }] }, [stroke], 1, false),
  ).toBeUndefined()
})
it('a rotated guide constrains the whole stroke even when approaching the paper edge', () => {
  const guide = { x: 400, y: 200, angle: 45 }
  expect(meetsGuide([383, 182, 0.7], guide, 600, 1)).toBe(true)
  expect(meetsGuide([940, 0, 0.3], guide, 600, 0.5)).toBe(false)
  for (const p of [
    [0, 0, 1],
    [10, 530, 0.4],
    [960, 590, 0.7],
  ] as [number, number, number][]) {
    const [x, y, f] = alongGuide(p, guide, 600)
    expect(x - y).toBeCloseTo(200)
    expect(y).toBeGreaterThanOrEqual(0)
    expect(y).toBeLessThanOrEqual(600)
    expect(f).toBe(p[2])
  }
})
it('scrolls across different heights at a constant visual offset with bounded visible neighbors', () => {
  const pages = Array.from({ length: 1000 }, (_, i) => ({ portrait: i % 2 === 1, paper: 0, tint: 0 }))
  const old = sheetHeight([], pages[0]) / 2,
    next = sheetHeight([], pages[1]) / 2
  const pos = rollPosition(pages, 0, -old - 14, 1000, 500)
  expect(pos).toEqual({ page: 1, y: next - 14, shift: old + next })
  const tiles = nearby(pages, pos.page, pos.y, 1000, 500)
  expect(tiles[0].offset + pos.y).toBe(-old - 14)
  expect(rollPosition(pages, 1, next + 3, 1000, 500).page).toBe(0)
  expect(rollPosition(pages, 999, -5000, 1000, 500).y).toBe(-next + 250)
  expect(nearby(pages, 300, 0, 300, 780).length).toBeLessThan(6)
})

it('smart folders combine bidirectional links, exact tags and other conditions without moving notes', () => {
  const books = [
    {
      id: 'books',
      title: '古文选',
      marks: [
        { id: 1, note: '#诗 胜日寻芳', links: [{ bookId: 'books', id: 2 }] },
        { id: 2, note: '#诗 春江水暖', photos: ['sample'] },
        { id: 3, note: '#诗歌 春江水暖', photos: ['sample'] },
      ],
    },
  ] as unknown as Book[]
  const all = books.flatMap((book) =>
    book.marks!.map((mark) => ({ book, mark, key: book.id + '/' + mark.id })),
  )
  expect(smartMatches(all, books, { name: '', query: '', types: ['linked'] })).toEqual(all.slice(0, 2))
  expect(smartMatches(all, books, { name: '', query: '#诗 春江', types: ['photo'] })).toEqual([all[1]])
})
