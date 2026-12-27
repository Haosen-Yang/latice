import { expect, it } from 'vitest'
import type { Mark, Book } from '../src/library'
import { backup, planRestore, validMark } from '../src/notes/backup'
import { TextHistory } from '../src/notes/documentText'
import {
  blocks,
  readArticle,
  writeArticle,
  moveBlock,
  insertPhotos,
  shiftImages,
  markdownArticle,
} from '../src/notes/paragraphs'
import { formatText } from '../src/notes/writingText'

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8m8AAAAASUVORK5CYII='
const mark: Mark = {
  id: 11,
  label: '第一行',
  note: '第一行\n第二行',
  at: { chapter: 0, ratio: 0, percent: 0 },
  quote: '',
}
const book: Book = { id: 'notebook', title: '随手记', format: '笔记', added: 1 }

it('distinguishes a genuine title from the first paragraph without breaking legacy documents', () => {
  expect(readArticle(mark, true)).toMatchObject({ title: '第一行', note: '第二行' })
  expect(readArticle({ ...mark, ...writeArticle(mark) }, true)).toMatchObject({
    title: undefined,
    note: mark.note,
  })
  expect(readArticle({ ...mark, ...writeArticle({ title: '仅标题', note: '' }) }, true)).toMatchObject({
    title: '仅标题',
    note: '',
  })
  expect(blocks({ note: '旧笔记', photos: [png] })).toEqual([{ text: '旧笔记' }, { src: png, index: 0 }])
})

it('inserts multiple photos at the caret, orders paragraphs and images identically in Markdown', () => {
  const start = insertPhotos({ note: '甲乙\n丙', photos: ['b'], photoLines: [1] }, ['a'], 1)
  expect(start).toEqual({ note: '甲\n乙\n丙', photos: ['a', 'b'], photoLines: [1, 2] })
  const changed = moveBlock(blocks(start), 3, 0)
  expect(changed).toEqual({ note: start.note, photos: ['b', 'a'], photoLines: [0, 1] })
  expect(markdownArticle(changed, (s) => s)).toBe('![图片 1](b)\n\n甲\n\n![图片 2](a)\n\n乙\n丙')
  expect(moveBlock(blocks(changed), 1, 4)).toEqual({
    note: '乙\n丙\n甲',
    photos: ['b', 'a'],
    photoLines: [0, 0],
  })
})

it('keeps selected picture slots while adding, removing, or splitting lines', () => {
  const source = { note: '甲乙\n丙', photos: ['a', 'b'], photoLines: [1, 2] }
  expect(shiftImages(source, '乙\n丙')).toEqual([1, 2])
  expect(shiftImages(source, '序\n甲乙\n丙')).toEqual([2, 3])
  expect(shiftImages(source, '甲\n乙\n丙')).toEqual([2, 3])
  expect(shiftImages(source, '甲乙\n丙\n丁')).toEqual([1, 2])
  expect(shiftImages(source, '')).toEqual([0, 0])
})

it('round trips headings and image positions through backup, rejecting malformed order', () => {
  const draft = { title: '标题', note: 'A\nB', photos: [png, png], photoLines: [0, 1] }
  const next = { ...mark, ...writeArticle(draft) }
  expect(next.photoLines).toEqual([1, 2])
  const restored = planRestore(backup([{ ...book, marks: [next] }]), [book]).changes.get(book.id)![0]
  expect(readArticle(restored, true)).toEqual(draft)
  for (const photoLines of [[2, 1], [1], [0, 4], [-1, 1], [0, 1.5]])
    expect(validMark({ ...next, photoLines })).toBe(false)
  expect(validMark({ ...mark, photos: [png] })).toBe(true)
})

it('can undo photo-only movement and redo with identical text', () => {
  const before = { note: '甲\n乙', photos: ['a'], photoLines: [0] }
  const after = { ...before, photoLines: [1] }
  const h = new TextHistory()
  h.record(before, 'note', after.note, undefined, 0, true)
  expect(h.step(after)).toMatchObject(before)
  expect(h.step(before, true)).toMatchObject(after)
})

it('returns headings, tasks, lists and quotes to body text without deleting their content', () => {
  const note = '## 标题\n- [x] 完成\n1. 第一项\n> 引用'
  expect(formatText(note, 0, note.length, 'body').insert).toBe('标题\n完成\n第一项\n引用')
})

it('inserts a divider without erasing the selection or duplicating a line break', () => {
  for (const s of ['甲乙', '甲\n乙']) {
    const result = formatText(s, 0, 1, 'divider')
    expect(s.slice(0, result.from) + result.insert + s.slice(result.to)).toBe('甲\n---\n乙')
    expect(result.start).toBe(6)
  }
})
