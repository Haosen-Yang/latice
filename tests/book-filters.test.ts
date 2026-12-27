import { describe, expect, it } from 'vitest'
import { sameTitleGroups, smartBooks } from '../src/book-filters'
import type { Book } from '../src/library'

const day = 86400000
const now = 100 * day
function book(id: string, title: string, author?: string, extra: Partial<Book> = {}): Book {
  return { id, title, author, format: 'EPUB', added: now, ...extra }
}
const record = (percent: number, updatedAt = 0) => ({
  progress: { chapter: 0, ratio: percent, percent },
  updatedAt,
})

describe('智能整理', () => {
  it('规范书名和作者，保留不同作者、标点和卷次，忽略空书名', () => {
    const books = [
      book('a', ' 《Ｃ++  入门》', 'Li  Ming'),
      book('b', ' C++ 入门', 'li ming', { format: 'PDF' }),
      book('c', 'C++ 入门', '其他作者'),
      book('d', 'C++ 入门', undefined),
      book('e', 'C 入门', 'Li Ming'),
      book('f', 'C++ 入门 第二卷', 'Li Ming'),
      book('g', ' ', 'Li Ming'),
      book('h', '', 'Li Ming'),
    ]
    expect(sameTitleGroups(books)).toEqual([[books[0], books[1]]])
    expect(smartBooks('疑似重复', books, {}, 'pdf').books).toEqual(books.slice(0, 2))
  })
  it('同组相邻，搜索保留匹配的整个组，不修改书库原顺序', () => {
    const books = [book('1', '江南'), book('2', '江北'), book('3', '江南'), book('4', '江北')]
    expect(smartBooks('疑似重复', books, {}, '').books.map((b) => b.id)).toEqual(['1', '3', '2', '4'])
    expect(smartBooks('疑似重复', books, {}, '江北').books.map((b) => b.id)).toEqual(['2', '4'])
    expect(books.map((b) => b.id)).toEqual(['1', '2', '3', '4'])
  })
  it('区分已打开、部分阅读与手工标成读完，分组过滤空格', () => {
    const books = [
      book('a', '一', '', { opened: now, group: '学习' }),
      book('b', '二', '', { finishedAt: now }),
      book('c', '三', '', { group: ' ' }),
      book('d', '四'),
    ]
    const entries = { a: record(0), b: record(0.3), c: record(0.35), d: record(1) }
    expect(smartBooks('读到一半', books, entries, '').books).toEqual([books[2]])
    expect(smartBooks('未分组', books, entries, '').books).toEqual(books.slice(1))
  })
  it('按最近一次本机或已同步的记录计算，满30天才纳入，排除未打开', () => {
    const books = [
      book('a', '一', '', { opened: now - 30 * day }),
      book('b', '二', '', { opened: now - 85 * day }),
      book('c', '三', '', { opened: now - 50 * day }),
      book('d', '四'),
    ]
    const found = smartBooks('久未打开', books, { b: record(0.5, now - day) }, '', now)
    expect(found.books).toEqual([books[2], books[0]])
  })
})
