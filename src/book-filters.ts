import type { Book, Position } from './library'
import { compactISBN, isbnKey } from './book-catalog'
export const smartFilters = ['疑似重复', '未分组', '读到一半', '久未打开', '相同书号', '有笔记']

export function editionNotes(book: Book) {
  const marks = book.marks || []
  const notes = marks.filter((m) => m.note?.trim() || m.ink?.length || m.photos?.length).length
  const other = marks.length - notes
  return notes + ' 笔记' + (other ? ' · ' + other + ' 标记' : '')
}

function normalized(value = '') {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

// Keep a weak index of immutable book rows. Replacing an edited book
// automatically invalidates its entry, and removed rows can be collected.
const searchIndex = new WeakMap<Book, string>()
function searchText(book: Book) {
  const existing = searchIndex.get(book)
  if (existing !== undefined) return existing
  const c = book.catalog
  const value = normalized(
    [
      book.title,
      book.author,
      book.group,
      book.format,
      c?.series,
      c?.publisher,
      c?.year,
      c?.isbn,
      compactISBN(c?.isbn),
      isbnKey(c?.isbn),
      ...(c?.tags || []),
    ].join(' '),
  )
  searchIndex.set(book, value)
  return value
}
export function bookLookup(raw: string) {
  const terms =
    normalized(raw)
      .replace(/[“”]/g, '"')
      .match(/"[^"]+"|\S+/g) ?? []
  const words = terms
    .map((t) => t.replace(/^"|"$/g, ''))
    .filter(Boolean)
    .map((word) => isbnKey(word) || word)
  return (book: Book) => {
    if (!words.length) return true
    const text = searchText(book)
    return words.every(
      (w) =>
        text.includes(w) || (w[0] === '#' && book.catalog?.tags?.some((t) => normalized(t) === w.slice(1))),
    )
  }
}
export function sameIsbnGroups(books: Book[]) {
  const byISBN = new Map<string, Book[]>()
  for (const b of books) {
    const id = isbnKey(b.catalog?.isbn)
    if (!id) continue
    let group = byISBN.get(id)
    if (!group) byISBN.set(id, (group = []))
    group.push(b)
  }
  return [...byISBN.values()].filter((g) => g.length > 1)
}

// Keep punctuation, volume numbers and edition labels. A missing author
// matches only another missing author, never a named author.
export function sameTitleGroups(books: Book[]) {
  const byName = new Map<string, Book[]>()
  for (const book of books) {
    const title = normalized(book.title)
      .replace(/^《(.*)》$/, '$1')
      .trim()
    if (!title) continue
    const key = JSON.stringify([title, normalized(book.author)])
    const siblings = byName.get(key)
    if (siblings) siblings.push(book)
    else byName.set(key, [book])
  }
  return [...byName.values()].filter((list) => list.length > 1)
}

type Records = Record<string, { progress: Position; updatedAt: number }>
export function lastOpened(book: Book, entries: Records) {
  return Math.max(book.opened || 0, entries[book.id]?.updatedAt || 0)
}
export function smartBooks(filter: string, books: Book[], entries: Records, query: string, now = Date.now()) {
  const matches = bookLookup(query)
  if (filter === '疑似重复' || filter === '相同书号') {
    const all = filter === '疑似重复' ? sameTitleGroups(books) : sameIsbnGroups(books)
    const groups = all.filter((group) => group.some(matches))
    return { books: groups.flat(), groups }
  }
  const found = books.filter((book) => {
    if (!matches(book)) return false
    switch (filter) {
      case '有笔记':
        return !!book.marks?.length
      case '未分组':
        return !book.group?.trim()
      case '读到一半': {
        const percent = entries[book.id]?.progress?.percent
        return !book.finishedAt && percent > 0 && percent < 1
      }
      case '久未打开': {
        const stamp = lastOpened(book, entries)
        return stamp > 0 && now - stamp >= 30 * 86400000
      }
      default:
        return true
    }
  })
  if (filter === '久未打开') found.sort((a, b) => lastOpened(a, entries) - lastOpened(b, entries))
  return { books: found, groups: [] }
}
