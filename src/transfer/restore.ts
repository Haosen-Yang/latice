import {
  libraryWrite,
  notebook,
  sampleBook,
  shelfChanges,
  storedDocument,
  type Book,
  type Position,
} from '../library'
import { stagePositions } from '../sync'
import { missingMarks, type Incoming } from './package'

function pristineExample(b: Book) {
  const original = sampleBook(b.id)
  return (
    original &&
    b.added === original.added &&
    b.title === original.title &&
    b.author === original.author &&
    b.group === original.group &&
    !b.jacket &&
    !b.catalog &&
    b.favorite === undefined &&
    b.want === undefined &&
    !b.opened &&
    !b.finishedAt &&
    !b.marks?.length
  )
}

export async function restoreLibrary(
  rows: Incoming[],
  organizer?: { apply: () => boolean; rollback: () => void },
) {
  const tx = await libraryWrite()
  const books = tx.objectStore('books')
  const originals = tx.objectStore('originals')
  const changes: Book[] = []
  const positions = new Map<string, Position>()
  let notes = 0,
    added = 0
  let foldersChanged = false
  let staged: ReturnType<typeof stagePositions> | undefined
  const groupKey = 'moyu-groups'
  let before: string | null = null,
    after: string | undefined
  try {
    for (const row of rows) {
      const { book, file, bytes, progress } = row
      const current = (await books.get(book.id)) ?? (book.id === notebook.id ? notebook : undefined)
      if (Boolean(current) !== row.existed) throw Error('预览后书库已变动，请重新选择书库包。')
      const incoming = missingMarks(current, book.marks)
      if (incoming.length !== row.addedMarks) throw Error('预览后笔记发生变化，请重新打开备份。')
      const base = current && !pristineExample(current) ? current : book
      const marks = [...incoming, ...(current?.marks || [])].sort((a, b) => b.id - a.id)
      const merged = { ...base, marks, trash: current?.trash }
      if (file && (!current || (await originals.getKey(book.id)) === undefined)) {
        await originals.add(bytes ? storedDocument(file, bytes) : file, book.id)
      }
      if (!current) added++
      if (progress) positions.set(book.id, progress)
      notes += incoming.length
      changes.push(merged)
      await books.put(merged)
    }
    // Reserve both settings writes before committing the IndexedDB transaction.
    // A quota error aborts every new book; publish React state only after tx.done.
    before = localStorage.getItem(groupKey)
    const groups: string[] = before === null ? ['公版经典'] : JSON.parse(before)
    const next = new Set(groups)
    for (const b of changes) if (b.group) next.add(b.group)
    if (next.size > groups.length) {
      const encoded = JSON.stringify([...next])
      localStorage.setItem(groupKey, encoded)
      after = encoded
    }
    staged = stagePositions(positions)
    foldersChanged = organizer?.apply() ?? false
    await tx.done
  } catch (e) {
    if (tx.error === null) {
      try {
        tx.abort()
      } catch {
        /* Transaction already completed or rolled back. */
      }
    }
    await tx.done.catch(() => {})
    staged?.rollback()
    if (foldersChanged) organizer?.rollback()
    if (after !== undefined && localStorage.getItem(groupKey) === after) {
      if (before === null) localStorage.removeItem(groupKey)
      else localStorage.setItem(groupKey, before)
    }
    throw e
  }
  staged.publish()
  shelfChanges?.postMessage('changed')
  return { books: changes, added, notes, positions: staged.count, foldersChanged }
}
