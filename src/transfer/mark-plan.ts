import type { Mark, Book } from '../library'

// v1 is JSON. Write large pictures, paper and strokes before the mutable
// caption and dates. Appending a stroke or changing the title can then reuse
// the preceding 512 KiB chunks, even with older readers of the same format.
export function mediaFirst(mark: Mark): Mark {
  const { photos, sheets, ink, ...fields } = mark
  return photos?.length || sheets?.length || ink?.length ? { photos, sheets, ink, ...fields } : mark
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]))
  if (Array.isArray(b)) return false
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>
  for (const k in left) if (!equal(left[k], right[k])) return false
  for (const k in right) if (!(k in left) && right[k] !== undefined) return false
  return true
}
function identity({ id: _, modifiedAt: __, ...rest }: Mark) {
  return rest
}
export const sameMark = (a: Mark, b: Mark) =>
  a.note === b.note && a.quote === b.quote && a.label === b.label && equal(identity(a), identity(b))
export type Group = { id: string; title: string; marks: Mark[] }

// A restore may run more than once. Do not revive tombstones during ordinary
// imports. A deliberate recovery can rescue a deleted mark under a fresh ID.
export function reconcile(groups: Group[], books: Book[], policy: 'copy' | 'skip' | 'rescue' = 'copy') {
  const known = new Map(books.map((book) => [book.id, book]))
  const changes = new Map<string, Mark[]>()
  const remap = new Map<string, number>()
  const copies = new Set<string>()
  let duplicates = 0,
    total = 0
  const missing: string[] = []
  const seen = new Set<string>()
  // Bulk restores can have thousands of edits sharing their old IDs. Build a
  // short-lived index only for books with collisions; equality is still checked
  // against each complete candidate, including media and link destinations.
  const lookup = new Map<string, Map<string, Mark[]>>()
  function signature(mark: Mark) {
    return [
      mark.note?.length,
      mark.note?.slice(0, 32),
      mark.note?.slice(-16),
      mark.quote?.slice(0, 30),
      mark.label?.slice(0, 30),
      mark.at?.chapter,
      mark.at?.ratio,
      mark.ink?.length,
      mark.ink?.[0]?.points?.length,
      mark.photos?.length,
      mark.sheets?.length,
      mark.links?.length,
    ].join('|')
  }
  function matching(id: string, mark: Mark) {
    let index = lookup.get(id)
    if (!index) {
      index = new Map<string, Mark[]>()
      for (const previous of known.get(id)?.marks ?? []) {
        const key = signature(previous)
        const rows = index.get(key)
        if (rows) rows.push(previous)
        else index.set(key, [previous])
      }
      lookup.set(id, index)
    }
    return index.get(signature(mark)) ?? []
  }
  for (const group of groups) {
    if (seen.has(group.id)) throw Error('同一书籍在备份中重复，未导入。')
    seen.add(group.id)
    const book = known.get(group.id)
    if (!book) {
      missing.push(group.title)
      continue
    }
    const local = new Map(book.marks?.map((m) => [m.id, m]))
    const trashed = new Set(book.trash?.map((t) => t.mark.id))
    const reserved = new Set([...local.keys(), ...trashed, ...group.marks.map((m) => m.id)])
    if (new Set(group.marks.map((m) => m.id)).size !== group.marks.length)
      throw Error('同一本书含重复笔记编号，未导入。')
    let next = Date.now()
    const incoming: Mark[] = []
    for (const mark of group.marks) {
      const previous = local.get(mark.id)
      const removed = trashed.has(mark.id)
      if ((removed && policy !== 'rescue') || (previous && (policy === 'skip' || sameMark(mark, previous)))) {
        duplicates++
        continue
      }
      if (previous || removed) {
        const existing = matching(book.id, mark).find((m) => sameMark(m, mark))
        if (existing) {
          remap.set(book.id + '#' + mark.id, existing.id)
          duplicates++
          continue
        }
        while (reserved.has(next)) next++
        reserved.add(next)
        copies.add(book.id + '#' + next)
        remap.set(book.id + '#' + mark.id, next)
        incoming.push({ ...mark, id: next++ })
      } else incoming.push(mark)
      total++
    }
    if (incoming.length) changes.set(book.id, incoming)
  }
  // Rewrite only the incoming copies. Never mutate existing records or the
  // source object which may be used for a second preview.
  function linked(mark: Mark) {
    if (!mark.links?.length) return mark
    return {
      ...mark,
      links: mark.links.map((ref) => ({ ...ref, id: remap.get(ref.bookId + '#' + ref.id) ?? ref.id })),
    }
  }
  if (remap.size) {
    const origins = new Map([...remap].map(([old, n]) => [old.split('#')[0] + '#' + n, old]))
    // Mutually linked copies have no first node that can be recognised on
    // its own. Tentatively map unique matching bodies, then discard any
    // hypothesis whose full links do not match. Never collapse distinct IDs
    // on the basis of a title or a partial comparison.
    const candidates = new Map<string, { mark: Mark; duplicate: Mark; origin: string }>()
    for (const [id, marks] of changes)
      for (const mark of marks) {
        const key = id + '#' + mark.id
        if (!mark.links?.length || !copies.has(key)) continue
        const body = { ...mark, links: undefined }
        const found = matching(id, mark).filter((m) => sameMark(body, { ...m, links: undefined }))
        if (found?.length !== 1) continue
        const origin = origins.get(key)!
        candidates.set(key, { mark, duplicate: found[0], origin })
        remap.set(origin, found[0].id)
      }
    let changed = true
    while (changed) {
      changed = false
      for (const [key, { mark, duplicate, origin }] of candidates) {
        if (sameMark(linked(mark), duplicate)) continue
        remap.set(origin, mark.id)
        candidates.delete(key)
        changed = true
      }
    }
    let hasDuplicates = false
    do {
      hasDuplicates = false
      for (const [id, marks] of changes) {
        const keep = marks.filter((mark) => {
          const key = id + '#' + mark.id
          if (!mark.links?.length || !copies.has(key)) return true
          const next = linked(mark)
          const duplicate = matching(id, next).find((m) => sameMark(m, next))
          if (!duplicate) return true
          remap.set(origins.get(key)!, duplicate.id)
          copies.delete(key)
          total--
          duplicates++
          hasDuplicates = true
          return false
        })
        if (keep.length) changes.set(id, keep)
        else changes.delete(id)
      }
    } while (hasDuplicates)
    for (const [id, marks] of changes) changes.set(id, marks.map(linked))
  }
  return { changes, missing, total, duplicates, copies }
}

// A selected note may refer to other unchecked notes, including cyclic
// references. Offer one action to include all reachable records.
export function linkedRecords(changes: Map<string, Mark[]>, excluded: ReadonlySet<string>) {
  const required = new Set<string>()
  if (!excluded.size) return required
  const byId = new Map<string, Mark>(),
    pending: Mark[] = []
  for (const [id, marks] of changes)
    for (const mark of marks) {
      const key = id + '#' + mark.id
      if (excluded.has(key)) byId.set(key, mark)
      else pending.push(mark)
    }
  for (const mark of pending)
    for (const link of mark.links || []) {
      const key = link.bookId + '#' + link.id
      const target = byId.get(key)
      if (target && !required.has(key)) {
        required.add(key)
        pending.push(target)
      }
    }
  return required
}
