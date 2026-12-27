import { describe, expect, it } from 'vitest'
import type { Book } from '../src/library'
import { catalogFields, isbnKey } from '../src/book-catalog'
import { bookLookup, smartBooks } from '../src/book-filters'
import { archiveFields } from '../src/transfer/archive'
import { annualGoal, annualReading } from '../src/annual-reading'
const a: Book = {
  id: 'a',
  title: '年度选集',
  format: 'TXT',
  added: 1,
  author: 'Li Ming',
  group: '课外阅读',
  catalog: {
    isbn: '0-306-40615-2',
    year: '2007',
    publisher: '小春风',
    series: '小丛书',
    tags: ['古典', '生活'],
  },
}
describe('catalog', () => {
  it('normalizes 10- and 13-digit ISBNs without treating typos as a match', () => {
    expect(isbnKey('0-306-40615-2')).toBe('9780306406157')
    expect(isbnKey('978-0-306-40615-7')).toBe('9780306406157')
    expect(isbnKey('9780306406154')).toBe('')
    expect(isbnKey('0-306-40615-7')).toBe('')
    const other = { ...a, id: 'b', title: '选集', catalog: { isbn: '9780306406157' } }
    expect(bookLookup('0-306-40615-2')(other)).toBe(true)
    expect(smartBooks('相同书号', [a, other], {}, '年度').books).toEqual([a, other])
  })
  it('indexes compact normalized terms, quoted exact phrases and tags', () => {
    for (const query of ['ＴＸＴ 选集 li', '“li ming” #生活', '9780306406157 小丛书', '2007 课外 小春风'])
      expect(bookLookup(query)(a)).toBe(true)
    expect(bookLookup('#典')(a)).toBe(false)
    expect(bookLookup('“li min g”')(a)).toBe(false)
  })
  it('whitelists archive fields, trims duplicates and rejects malformed data', () => {
    const sample = { ...a, catalog: { ...a.catalog, private: 'secret', tags: ['古典', ' 古典 ', '生活'] } }
    expect(archiveFields(sample).catalog).toEqual(a.catalog)
    expect(() => catalogFields({ tags: ['x'.repeat(25)] })).toThrow()
    expect(() => catalogFields({ year: '19xx' })).toThrow()
    expect(() => catalogFields({ isbn: '1234567890' })).toThrow()
    expect(catalogFields({ tags: [], year: '' })).toBeUndefined()
  })
})
describe('annual reading', () => {
  it('groups local calendar dates and finished books independently', () => {
    const first = { ...a, finishedAt: new Date(2026, 0, 1).getTime() }
    const second = { ...a, id: 'b', finishedAt: new Date(2025, 11, 31).getTime() }
    const data = annualReading(
      2026,
      {
        '2026-01-01': { a: 300, b: 520 },
        '2026-01-02': { a: 210 },
        '2025-12-31': { b: 82 },
        '2026-12-31': { c: 0 },
      },
      [first, second],
    )
    expect(data.total).toBe(1030)
    expect(data.days).toBe(2)
    expect(data.read).toBe(2)
    expect(data.months[0]).toEqual({ time: 1030, days: 2 })
    expect(data.finished).toEqual([first])
  })
  it('keeps yearly targets optional and integral', () => {
    for (const raw of [null, '', '-2', '1.7', '10000', 'NaN']) expect(annualGoal(raw)).toBe(0)
    expect(annualGoal('48')).toBe(48)
  })
})
