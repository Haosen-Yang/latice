import { expect, it } from 'vitest'
import type { Book, Mark } from '../src/library'
import { backup, planRestore, validMark } from '../src/notes/backup'
import { nextMarkId } from '../src/notes/id'
import { reviewText } from '../src/notes/review'
const mark: Mark = {
  id: 300,
  at: { chapter: 2, percent: 0.6, ratio: 0.5 },
  label: '章节',
  quote: '原文',
  note: '摘录内容',
  folder: '读诗',
  pinned: true,
  links: [{ bookId: 'notebook', id: 50 }],
}
const book: Book = {
  id: 'test',
  title: '诗集',
  format: 'TXT',
  added: 50,
  marks: [mark],
  trash: [{ deletedAt: 401, mark: { ...mark, id: 301, note: '已删除' } }],
}
it('keeps mark identities separate from recycled or very new imports', () => {
  expect(nextMarkId(book, 300)).toBe(302)
  expect(nextMarkId({ ...book, marks: [{ ...mark, id: 8640000000000000 }] }, 400)).toBe(400)
})
it('backs up folders and links without deleted entries and avoids reviving duplicates', () => {
  const raw = backup([book])
  expect(raw).not.toContain('已删除')
  expect(planRestore(raw, [{ ...book, marks: [] }]).changes.get(book.id)).toEqual([mark])
  expect(planRestore(raw, [{ ...book, marks: [], trash: [{ mark, deletedAt: 500 }] }]).duplicates).toBe(1)
  expect(validMark({ ...mark, pinned: 'true' as unknown as boolean })).toBe(false)
  expect(validMark({ ...mark, links: [{ bookId: 'x/y', id: 2 }] })).toBe(false)
  expect(validMark({ ...mark, links: Array(51).fill(mark.links![0]) })).toBe(false)
  expect(validMark({ ...mark, folder: '\n' })).toBe(false)
})
it('splits a formatted question template before showing an answer or its source', () => {
  expect(reviewText({ ...mark, note: '## 这是谁写的？\n\n**答案**\n王维\n\n**依据**\n> 卷二' })).toEqual({
    front: '这是谁写的？',
    answer: '王维',
    source: '卷二\n原文',
  })
})
