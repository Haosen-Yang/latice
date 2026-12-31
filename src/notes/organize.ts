import { libraryWrite, versionRange, shelfChanges, type Book } from '../library'
import { scheduleKey, type Entry } from './review'
import { noteLines } from './writingText'
import { completeSlice } from '../hanzi'

export function noteTitle(text: string, ink: boolean, photos?: string[]) {
  const first = noteLines(text).next().value
  if (first?.checkbox !== undefined) return '待办清单'
  if (first?.code) return '代码笔记'
  return (
    completeSlice(first?.text.replace(/(\*\*|~~|`)(.*?)\1/g, '$2') ?? '', 0, 36) ||
    (ink ? '手写笔记' : photos?.length ? '图片笔记' : '关联笔记')
  )
}

export type Operation =
  | { kind: 'folder'; folder?: string }
  | { kind: 'pin'; pinned: boolean }
  | { kind: 'trash' | 'restore' | 'purge' }
export function organize(book: Book, ids: Set<number>, action: Operation, now: number) {
  const marks = book.marks || []
  const trash = book.trash || []
  const inBin = action.kind === 'restore' || action.kind === 'purge'
  const targets = (inBin ? trash.map((item) => item.mark) : marks).filter((m) => ids.has(m.id))
  if (targets.length !== ids.size) throw Error('所选记录已在其他窗口更改，请重新选择。')
  if (inBin) {
    if (marks.some((m) => ids.has(m.id))) throw Error('已有相同编号的笔记，请先检查备份。')
    return {
      ...book,
      marks: action.kind === 'restore' ? [...marks, ...targets].sort((a, b) => b.id - a.id) : marks,
      trash: trash.filter((t) => !ids.has(t.mark.id)),
    }
  }
  if (action.kind === 'trash')
    return {
      ...book,
      marks: marks.filter((m) => !ids.has(m.id)),
      trash: [...targets.map((mark) => ({ mark, deletedAt: now })), ...trash],
    }
  return {
    ...book,
    marks: marks.map((m) =>
      !ids.has(m.id)
        ? m
        : action.kind === 'folder'
          ? { ...m, folder: action.folder }
          : action.kind === 'pin'
            ? { ...m, pinned: action.pinned }
            : m,
    ),
  }
}

// Read every affected book before writing any. A missing record leaves the whole selection intact.
export async function organizeNotes(entries: Entry[], action: Operation, update: (book: Book) => void) {
  const groups = new Map<string, Set<number>>()
  for (const { book, mark } of entries) {
    if (!groups.has(book.id)) groups.set(book.id, new Set())
    groups.get(book.id)!.add(mark.id)
  }
  const purge = action.kind === 'purge' && import.meta.env.MODE === 'android'
  const tx = await libraryWrite(purge)
  const books = tx.objectStore('books')
  const current = await Promise.all([...groups.keys()].map((id) => books.get(id)))
  const now = Date.now()
  const updated = current.map((book) => {
    if (!book) throw Error('找不到原书，请刷新后再试。')
    return organize(book, groups.get(book.id)!, action, now)
  })
  const removeVersions = purge
    ? entries.map(({ book, mark }) => tx.objectStore('revisions').delete(versionRange(book.id, mark.id)))
    : []
  await Promise.all([...removeVersions, ...updated.map((book) => books.put(book)), tx.done])
  updated.forEach(update)
  shelfChanges?.postMessage('changed')
  if (action.kind === 'purge') for (const item of entries) localStorage.removeItem(scheduleKey(item.key))
}
