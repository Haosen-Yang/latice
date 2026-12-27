import type { Book, Mark } from '../library'
import type { Prefs } from '../Panels'
import type { Source, Args } from './sources'

export type Undo = () => Promise<void>

// Called inside saveBook's write transaction. A later edit, restore or sync
// must never be lost because a stale conversation still has an undo button.
export function removeUnmodified(current: Book, saved: Mark, now = Date.now()): Book {
  const marks = current.marks || []
  const match = marks.find((m) => m.id === saved.id)
  if (!match || JSON.stringify(match) !== JSON.stringify(saved))
    throw Error('这条笔记已变更或移除，无法自动撤销。请在笔记中核对。')
  return {
    ...current,
    marks: marks.filter((m) => m.id !== saved.id),
    trash: [{ mark: match, deletedAt: now }, ...(current.trash || [])],
  }
}

export function undoLayout(current: Prefs, before: Prefs, patch: Partial<Prefs>): Prefs {
  const restored = { ...current }
  for (const key of Object.keys(patch) as (keyof Prefs)[]) {
    if (current[key] !== patch[key]) throw Error('排版已经更改。为保留新的设置，本次未撤销。')
    if (Object.prototype.hasOwnProperty.call(before, key)) Object.assign(restored, { [key]: before[key] })
    else delete restored[key]
  }
  return restored
}

export function relatedDraft(args: Args, sources: Source[]) {
  if (
    typeof args.title !== 'string' ||
    !args.title.trim() ||
    args.title.length > 100 ||
    !Array.isArray(args.sections) ||
    !args.sections.length ||
    args.sections.length > 8
  )
    return
  const cited = new Map<number, Source>()
  const rows = [args.title.trim()]
  for (const row of args.sections) {
    if (
      typeof row?.body !== 'string' ||
      !row.body.trim() ||
      row.body.length > 700 ||
      !Array.isArray(row.sources) ||
      !row.sources.length ||
      row.sources.length > 6
    )
      return
    for (const id of row.sources) {
      const s = sources.find((s) => s.id === id)
      if (!s || s.noteId === undefined) return
      cited.set(id, s)
    }
    rows.push(row.body.trim() + ' ' + [...new Set(row.sources)].map((n) => '[' + String(n) + ']').join(''))
  }
  const links = [
    ...new Map(
      [...cited.values()].map((s) => [
        JSON.stringify([s.bookId, s.noteId]),
        { bookId: s.bookId, id: s.noteId! },
      ]),
    ).values(),
  ]
  if (links.length < 2 || links.length > 12) return
  const references = [...cited.values()].map((s) => '[' + s.id + '] 《' + s.title + '》 · ' + s.label)
  return {
    source: [...cited.values()][0],
    note: [...rows, '出处\n' + references.join('\n')].join('\n\n'),
    links,
  }
}

// Keep the relevant part of a long note, including search hits beyond the
// first screen. Mark offsets always refer to the original passage.
export function noteExcerpt(note: string, terms: string[], limit: number) {
  if (note.length <= limit || !terms.length) return note.slice(0, limit)
  const low = note.toLowerCase()
  const at = terms
    .filter(Boolean)
    .map((t) => low.indexOf(t.toLowerCase()))
    .find((n) => n >= 0)
  if (at === undefined || at < limit / 2) return note.slice(0, limit)
  const start = Math.min(at - Math.floor(limit / 3), note.length - limit + 1)
  return '…' + note.slice(start, start + limit - 1).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '')
}
