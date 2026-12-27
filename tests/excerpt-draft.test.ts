import { expect, it } from 'vitest'
import type { Book } from '../src/library'
import { addCitation, citations, removeCitation, saveCitations } from '../src/excerpt-draft'
import { completeSlice, decodeEntry, hanCharacters } from '../src/hanzi'
const a = { at: { chapter: 0, ratio: 0, percent: 0 }, quote: '丽𪊨之水', label: '第一章', offset: 3 }
const b = { ...a, at: { chapter: 1, ratio: 0, percent: 0.5 }, label: '第二章' }
it('保留跨章相同文字，去掉同一处重复摘录，删除首条仍保留草稿和位置', () => {
  const draft = addCitation({ ...a, note: '比较两处' }, b)!
  expect(addCitation(draft, b)).toBe(draft)
  expect(citations(draft)).toHaveLength(2)
  const reduced = removeCitation(draft, 0)!
  expect(reduced).toMatchObject({ ...b, note: '比较两处' })
  expect(removeCitation(reduced, 0)).toMatchObject({ note: '比较两处', quote: '' })
})
it('合并保存时引用互链且编号避开旧笔记和回收站', () => {
  const book = { id: 'demo', marks: [{ id: 100 }], trash: [{ mark: { id: 102 } }] } as Book
  const result = saveCitations(book, addCitation({ ...a, note: '甲' }, b)!, 100)
  expect(result.marks.map((m) => m.id)).toEqual([101, 103, 100])
  expect(result.marks[0].links).toEqual([{ id: 103, bookId: 'demo' }])
  expect(result.marks[1].links).toEqual([{ id: 101, bookId: 'demo' }])
  expect(book.marks).toHaveLength(1)
})
it('区分 Unicode 字符和 UTF-16 坐标，裁切不得拆开补充平面字符', () => {
  expect(completeSlice('丽𪊨之水', 0, 2)).toBe('丽𪊨')
  expect(completeSlice('丽𪊨之水', 2, 4)).toBe('𪊨之')
  expect(hanCharacters('麗𪊨之水。A')).toEqual(['麗', '𪊨', '之', '水'])
  expect(decodeEntry('淼', ['miǎo', '⽔12'])).toMatchObject({ sound: 'miǎo', radical: '水', strokes: '12' })
})
