import type { Book, Mark, Position } from './library'
import { nextMarkId } from './notes/id'
export type Citation = { at: Position; label: string; quote: string; offset?: number }
export type ExcerptDraft = Citation & { note: string; others?: Citation[] }
function citation({ at, label, quote, offset }: Citation): Citation {
  return { at, label, quote, offset }
}
export function citations(draft: ExcerptDraft | null) {
  if (!draft?.quote) return []
  return [citation(draft), ...(draft.others ?? [])]
}
export function addCitation(draft: ExcerptDraft | null, next: Citation) {
  if (!next.quote.trim()) return draft
  if (!draft?.quote) return { ...citation(next), note: draft?.note || '' }
  const all = citations(draft)
  if (
    all.some(
      (c) =>
        c.quote === next.quote &&
        c.at.chapter === next.at.chapter &&
        (c.offset !== undefined ? c.offset === next.offset : Math.abs(c.at.ratio - next.at.ratio) < 0.0001),
    )
  )
    return draft
  if (all.length >= 50) throw Error('这组已有 50 段，请先保存再继续摘录。')
  return { ...draft, others: [...all.slice(1), citation(next)] }
}
export function removeCitation(draft: ExcerptDraft, i: number) {
  const all = citations(draft).filter((_, n) => n !== i)
  if (!all.length)
    return draft.note ? { at: draft.at, label: draft.label, note: draft.note, quote: '' } : null
  return { ...all[0], note: draft.note, others: all.slice(1) }
}

// One atomic book update. Citations use ordinary linked highlights so they
// survive export, WebDAV, the notebook graph and older reader versions.
export function saveCitations(book: Book, draft: ExcerptDraft, now = Date.now()) {
  const all = citations(draft)
  const joined: Mark[] = []
  let id = nextMarkId(book, now)
  for (const item of all.length ? all : [citation(draft)]) {
    id = nextMarkId(book, id)
    joined.push({
      ...item,
      id,
      modifiedAt: now,
      note: joined.length ? '' : draft.note.trim(),
      color: item.quote ? '#dea543' : undefined,
    })
    id++
  }
  if (joined.length > 1) {
    joined[0].links = joined.slice(1).map(({ id }) => ({ id, bookId: book.id }))
    for (const item of joined.slice(1)) item.links = [{ id: joined[0].id, bookId: book.id }]
  }
  return { ...book, marks: [...joined, ...(book.marks || [])] }
}
