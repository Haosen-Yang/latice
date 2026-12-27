import type { Book } from '../library'
import type { Entry } from './review'

export type NoteRef = { bookId: string; id: number }
export type Direction = 'out' | 'in' | 'both'
export type LinkedNote = Entry & { adjacent: Map<string, Direction> }
export const noteKey = ({ bookId, id }: NoteRef) => bookId + '/' + id

// Marks in the list share one immutable shelf snapshot. Index the two ends
// together so deleting or restoring a book never leaves stale backlinks.
const cache = new WeakMap<readonly Book[], Map<string, LinkedNote>>()

export function linkIndex(books: readonly Book[]) {
  const previous = cache.get(books)
  if (previous) return previous
  const nodes = new Map<string, LinkedNote>()
  for (const book of books) {
    for (const mark of book.marks || []) {
      const key = noteKey({ bookId: book.id, id: mark.id })
      nodes.set(key, { key, book, mark, adjacent: new Map() })
    }
  }
  for (const source of nodes.values()) {
    for (const ref of source.mark.links || []) {
      const target = nodes.get(noteKey(ref))
      if (!target || target === source) continue
      const mutual = target.adjacent.get(source.key) === 'out' || target.adjacent.get(source.key) === 'both'
      source.adjacent.set(target.key, mutual ? 'both' : 'out')
      target.adjacent.set(source.key, mutual ? 'both' : 'in')
    }
  }
  cache.set(books, nodes)
  return nodes
}

const fold = (text: string) => text.normalize('NFKC').toLowerCase()

const indexed = new WeakMap<Entry['mark'], string>()
export function contentForSearch(mark: Entry['mark']) {
  const hit = indexed.get(mark)
  if (hit !== undefined) return hit
  const fields = [mark.label, mark.note, mark.quote, mark.folder]
  for (const line of mark.ink || []) if (line.text) fields.push(line.text)
  for (const page of mark.sheets || []) if (page.transcript) fields.push(page.transcript)
  const text = fold(fields.join('\n'))
  indexed.set(mark, text)
  return text
}
export function searchNotes(entries: LinkedNote[], query: string, exclude?: string) {
  const terms = fold(query).trim().split(/\s+/).filter(Boolean)
  return entries.filter(({ key, book, mark }) => {
    if (key === exclude) return false
    if (!terms.length) return true
    const text = fold([book.title, book.author].join('\n')) + '\n' + contentForSearch(mark)
    return terms.every((term) => text.includes(term))
  })
}

// Breadth first, with every direct neighbour ahead of second-degree links.
// Ignore missing/deleted targets and stop at two steps to keep review relevant.
export function nearbyNotes(index: Map<string, LinkedNote>, key: string, depth = 2) {
  const origin = index.get(key)
  if (!origin) return []
  const entries = [origin]
  const seen = new Set<string>([key])
  let start = 0
  for (let level = 0; level < depth && start < entries.length; level++) {
    const end = entries.length
    for (; start < end; start++) {
      for (const id of entries[start].adjacent.keys()) {
        const other = index.get(id)
        if (!other || seen.has(id)) continue
        seen.add(id)
        entries.push(other)
      }
    }
  }
  return entries
}

export function routesFrom(index: Map<string, LinkedNote>, start: string) {
  const distance = new Map<string, number>()
  const parent = new Map<string, string>()
  const queue: string[] = []
  if (index.has(start)) {
    distance.set(start, 0)
    queue.push(start)
  }
  for (let i = 0; i < queue.length; i++) {
    const node = index.get(queue[i])!
    for (const key of node.adjacent.keys()) {
      if (!index.has(key) || distance.has(key)) continue
      distance.set(key, distance.get(node.key)! + 1)
      parent.set(key, node.key)
      queue.push(key)
    }
  }
  function pathTo(key: string) {
    const result: LinkedNote[] = []
    if (!distance.has(key)) return result
    let cursor: string | undefined = key
    while (cursor !== undefined) {
      result.push(index.get(cursor)!)
      cursor = parent.get(cursor)
    }
    return result.reverse()
  }
  return { distance, pathTo }
}

// Treat reverse links as navigable edges too. Keep isolated notes separate.
export function noteClusters(index: Map<string, LinkedNote>) {
  const seen = new Set<string>()
  const groups: LinkedNote[][] = []
  for (const [key, node] of index) {
    if (!node.adjacent.size || seen.has(key)) continue
    const group = [node]
    seen.add(key)
    for (let i = 0; i < group.length; i++) {
      for (const target of group[i].adjacent.keys()) {
        if (!index.has(target) || seen.has(target)) continue
        seen.add(target)
        group.push(index.get(target)!)
      }
    }
    group.sort((a, b) => b.adjacent.size - a.adjacent.size || b.mark.id - a.mark.id)
    groups.push(group)
  }
  return groups.sort((a, b) => b.length - a.length || b[0].mark.id - a[0].mark.id)
}
