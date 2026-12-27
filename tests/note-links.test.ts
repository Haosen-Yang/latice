import { describe, expect, it } from 'vitest'
import type { Book, Mark } from '../src/library'
import { linkIndex, searchNotes, type NoteRef } from '../src/notes/link-index'

const mark = (id: number, note: string, links: NoteRef[] = []): Mark => ({
  id,
  note,
  links,
  label: '第一节',
  quote: '数列',
  at: { chapter: 0, ratio: 0, percent: 0 },
})
const a = { bookId: 'a', id: 1 }
const b = { bookId: 'b', id: 1 }
const c = { bookId: 'b', id: 2 }
const first: Book = {
  id: 'a',
  title: '随手记',
  added: 0,
  format: '笔记',
  marks: [mark(1, '等比', [a, b, b, { bookId: 'missing', id: 7 }])],
}
const second: Book = {
  id: 'b',
  title: '数学',
  author: 'Euler',
  added: 0,
  format: 'PDF',
  marks: [mark(1, '#求和', [c]), mark(2, '级数', [b])],
}

describe('笔记关联', () => {
  it('跨书区分同号笔记，忽略重复、自环和缺失的笔记，双向关系只展示一次', () => {
    const shelf = [first, second]
    const nodes = linkIndex(shelf)
    expect(linkIndex(shelf)).toBe(nodes)
    expect([...nodes.get('a/1')!.adjacent]).toEqual([['b/1', 'out']])
    expect([...nodes.get('b/1')!.adjacent]).toEqual([
      ['a/1', 'in'],
      ['b/2', 'both'],
    ])
    expect([...nodes.get('b/2')!.adjacent]).toEqual([['b/1', 'both']])
    expect(linkIndex([second]).get('b/1')!.adjacent.has('a/1')).toBe(false)
    expect(linkIndex([second, first]).get('b/1')!.adjacent.get('a/1')).toBe('in')
  })
  it('可跨字段搜索书名、作者、标签和摘录，排除自己', () => {
    const entries = [...linkIndex([first, second]).values()]
    expect(searchNotes(entries, ' 数学  euler ＃求和 数列 ').map((n) => n.key)).toEqual(['b/1'])
    expect(searchNotes(entries, '数学 第一节', 'b/1').map((n) => n.key)).toEqual(['b/2'])
  })
})
