import { openDB } from 'idb'
import { syncOrganizer } from './organizer'
import { mergeBookInfo, type InfoConflict, type InfoDecision } from './book-merge'
import { mediaFirst, reconcile, sameMark, type Group } from './mark-plan'
import {
  extensions,
  libraryWrite,
  listBooks,
  notebook,
  originalFile,
  parse,
  readJson,
  removedBookIds,
  shelfChanges,
  versionRange,
  type Book,
  type Mark,
} from '../library'
import { defaults, type Prefs } from '../Panels'
import { validMark } from '../notes/backup'
import { archiveFields, validate } from './package'
import { matches, portable } from './cloud'
import type { Space } from '../webdav'
import type { Scope, Progress } from './vault'
import {
  CatalogChanged,
  Parts,
  catalogFields,
  emptyCatalog,
  points,
  sameAsset,
  type Catalog,
  type SavePoint,
} from './mirror-store'
export { points }
type Selection = Record<Scope, boolean>
type PrefMap = Record<string, Prefs>
type SyncResult = {
  added: number
  notes: number
  copies: number
  changedPrefs: boolean
  waiting: number
  organizer?: boolean
  conflicts: InfoConflict[]
}
const lastSyncBase = openDB('latice-library-sync', 1, {
  upgrade(db) {
    db.createObjectStore('base')
  },
})
const globalPref = 'moyu-pref',
  bookPref = 'moyu-book-prefs'
const localSettings = (): PrefMap => ({
  ...readJson<PrefMap>(bookPref, {}),
  global: { ...defaults, ...readJson<Partial<Prefs>>(globalPref, {}) },
})
const json = JSON.stringify
const info = (b: Book) => archiveFields({ ...b, opened: undefined, marks: undefined })
const markFields = (m: Mark) => archiveFields({ ...notebook, marks: [m] }).marks![0]
const sourceTypes = new Set(extensions)
const conflict = '同步时本机内容有变化，稍后会自动合并。'
const invalid = '网盘的图书或笔记格式有误，未应用更改。'

// Only submit the source bytes once per file id. Metadata and notes are
// independent, so a bookmark change never re-encodes the PDF or other books.
async function readInfo(parts: Parts, id: string, row: Catalog['books'][string]) {
  const b = (await parts.json(row.info)) as Book
  validate({ book: b })
  if (
    b.id !== id ||
    b.marks ||
    !sourceTypes.has(b.format.toLowerCase()) ||
    b.format !== b.format.toUpperCase()
  )
    throw Error(invalid)
  return info(b)
}
async function readMark(
  parts: Parts,
  id: number,
  ref: Catalog['notes'][string],
  reuse?: Awaited<ReturnType<Parts['fromJson']>>,
) {
  const mark = await parts.json(ref, reuse)
  if (!validMark(mark) || mark.id !== id) throw Error(invalid)
  return markFields(mark)
}

class Changes {
  saved = new Map<string, Book>()
  files = new Map<string, File>()
  earlier = new Map<string, Mark[]>()
  result: SyncResult = {
    added: 0,
    notes: 0,
    copies: 0,
    changedPrefs: false,
    waiting: 0,
    conflicts: [],
  }
  constructor(readonly before: Map<string, Book>) {}
  book(id: string) {
    return this.saved.get(id) ?? this.before.get(id)
  }
  revise(book: Book, mark: Mark, previous?: Mark) {
    if (previous) {
      const versions = this.earlier.get(book.id) ?? []
      versions.push(previous)
      this.earlier.set(book.id, versions)
    }
    const marks = (book.marks ?? []).filter((m) => m.id !== mark.id)
    marks.push(mark)
    this.saved.set(book.id, { ...book, marks })
    this.result.notes++
  }
  async commit(signal: AbortSignal) {
    if (!this.saved.size) return
    const tx = await libraryWrite(true, true)
    const books = tx.objectStore('books')
    const history = tx.objectStore('revisions')
    try {
      for (const [id, next] of this.saved) {
        signal.throwIfAborted()
        const local = (await books.get(id)) ?? (id === notebook.id ? notebook : undefined)
        // A note may have been edited while its sibling's file was downloading.
        // Re-read inside this transaction. Never overwrite an intervening edit.
        if (json(local) !== json(this.before.get(id))) throw Error(conflict)
        const file = this.files.get(id)
        if (file) await tx.objectStore('originals').add(file, id)
        for (const mark of this.earlier.get(id) ?? []) {
          const keys = await history.getAllKeys(versionRange(id, mark.id))
          const at = Math.max(Date.now(), (keys.at(-1)?.[2] || 0) + 1)
          await history.add(mark, [id, mark.id, at])
          for (const k of keys.slice(0, -7)) await history.delete(k)
        }
        signal.throwIfAborted()
        await books.put({
          ...next,
          marks: next.marks?.slice().sort((a, b) => b.id - a.id),
        })
      }
      await tx.done
    } catch (error) {
      if (!tx.error) {
        try {
          tx.abort()
        } catch {
          /* Transaction has already ended. */
        }
      }
      await tx.done.catch(() => {})
      throw error
    }
    shelfChanges?.postMessage('changed')
    window.dispatchEvent(new CustomEvent('latice-cloud-applied', { detail: { library: true } }))
  }
}

async function books(
  parts: Parts,
  remote: Catalog,
  base: Catalog,
  delta: Changes,
  restore: boolean,
  signal: AbortSignal,
  report: Progress,
  decision?: InfoDecision,
) {
  const removed = await removedBookIds()
  const ids = new Set([
    ...Object.keys(remote.books),
    ...[...delta.before.values()]
      .filter((b) => b.example === undefined && b.id !== notebook.id)
      .map((b) => b.id),
  ])
  let n = 0
  for (const id of ids) {
    signal.throwIfAborted()
    const local = delta.before.get(id),
      cloud = remote.books[id],
      seen = base.books[id]
    report('核对图书 ' + ++n + ' / ' + ids.size)
    if (!local) {
      // Deleting a book on one device must not remove it from other devices.
      // Respect both the local bin and a previously synchronized local removal.
      if (!cloud || (!restore && (seen || removed.has(id)))) continue
      const book = await readInfo(parts, id, cloud)
      const raw = await parts.read(cloud.source, id)
      const file = new File([raw], 'document.' + book.format.toLowerCase())
      signal.throwIfAborted()
      const parsed = await parse(file)
      book.cover = (parsed.doc ?? parsed.pdf).cover
      parsed.pdf?.destroy()
      delta.saved.set(id, book)
      delta.files.set(id, file)
      delta.result.added++
    } else if (!restore) {
      const payload = await parts.fromJson(info(local))
      if (!cloud) {
        const file = await originalFile(local)
        const source = await parts.put(file, await parts.identify(file), '上传图书')
        remote.books[id] = {
          info: await parts.put(payload.blob, payload.ref),
          source,
        }
      } else if (!sameAsset(payload.ref, cloud.info)) {
        if (seen && sameAsset(cloud.info, seen.info)) {
          cloud.info = await parts.put(payload.blob, payload.ref)
        } else {
          let incoming = await readInfo(parts, id, cloud)
          if (!seen || !sameAsset(payload.ref, seen.info)) {
            const ancestor = seen ? await readInfo(parts, id, seen) : undefined
            // A displayed choice only applies to the specific pair shown.
            const prefer =
              decision?.id === id &&
              sameAsset(decision.local, payload.ref) &&
              sameAsset(decision.remote, cloud.info)
                ? decision.prefer
                : undefined
            const result = mergeBookInfo(info(local), incoming, ancestor, prefer)
            if (result.fields.length) {
              delta.result.conflicts.push({
                id,
                title: local.title,
                local: payload.ref,
                remote: cloud.info,
                fields: result.fields,
              })
              continue
            }
            incoming = info(result.book)
            const merged = await parts.fromJson(incoming)
            if (!sameAsset(merged.ref, cloud.info)) cloud.info = await parts.put(merged.blob, merged.ref)
          }
          if (!sameAsset(payload.ref, cloud.info))
            delta.saved.set(id, {
              ...incoming,
              cover: local.cover,
              opened: local.opened,
              marks: local.marks,
              trash: local.trash,
            })
        }
      }
    }
    if (!restore) base.books[id] = remote.books[id]
  }
}

async function notes(
  parts: Parts,
  remote: Catalog,
  base: Catalog,
  delta: Changes,
  restore: boolean,
  signal: AbortSignal,
  report: Progress,
) {
  const rescued: Group[] = []
  const groups = new Map<string, Set<number>>()
  function include(id: string, n: number) {
    const keys = groups.get(id) ?? new Set<number>()
    keys.add(n)
    groups.set(id, keys)
  }
  for (const key of Object.keys(remote.notes)) {
    const [id, n] = key.split('#')
    include(id, Number(n))
  }
  for (const b of delta.before.values()) for (const m of b.marks ?? []) include(b.id, m.id)
  let n = 0
  const total = [...groups.values()].reduce((a, set) => a + set.size, 0)
  for (const [id, ids] of groups) {
    const book = delta.book(id)
    if (!book) {
      delta.result.waiting++
      continue
    }
    const active = new Map((book.marks ?? []).map((m) => [m.id, m]))
    const bin = new Set(book.trash?.map((x) => x.mark.id))
    let next = Date.now()
    const reserved = new Set([...ids, ...bin])
    const allocate = () => {
      while (reserved.has(next)) next++
      reserved.add(next)
      return next++
    }
    const fetched = new Map<number, Mark>()
    const restored: Group = { id, title: book.title, marks: [] }
    if (restore) rescued.push(restored)
    else
      for (const number of ids) {
        const key = id + '#' + number
        // Newly published copies can be present if the last upload succeeded
        // just before this device was closed. Read each of those only once.
        if (!active.has(number) && remote.notes[key] && !base.notes[key] && !bin.has(number))
          fetched.set(number, await readMark(parts, number, remote.notes[key]))
      }
    for (const number of ids) {
      signal.throwIfAborted()
      n++
      if (n === 1 || n === total || n % 20 === 0) report('合并笔记 ' + n + ' / ' + total)
      const key = id + '#' + number
      const here = active.get(number),
        cloud = remote.notes[key],
        seen = base.notes[key]
      if (restore) {
        if (cloud) restored.marks.push(await readMark(parts, number, cloud))
        continue
      }
      if (!here) {
        const addition = fetched.get(number)
        if (addition) delta.revise(delta.book(id)!, addition)
      } else {
        if (!validMark(here)) throw Error('有一条笔记无法同步，请先检查笔记内容。')
        const local = markFields(here)
        const arranged = mediaFirst(local)
        const item = await parts.fromJson(arranged)
        let original: typeof item.ref | undefined
        async function matches(ref?: typeof item.ref) {
          if (sameAsset(ref, item.ref)) return true
          if (!ref || ref.size !== item.ref.size || arranged === local) return false
          // An unchanged 0.5 note may still have the old field order.
          original ??= (await parts.fromJson(local)).ref
          return sameAsset(ref, original)
        }
        if (!cloud || sameAsset(cloud, seen)) {
          if (!(await matches(cloud))) remote.notes[key] = await parts.put(item.blob, item.ref)
        } else if (!(await matches(cloud))) {
          const incoming = await readMark(parts, number, cloud, item)
          const same = sameMark(local, incoming)
          if (same) {
            // Keep the remote ordering and updatedAt to avoid an upload loop.
            delta.revise(delta.book(id)!, incoming)
          } else if (!(await matches(seen)) && ![...fetched.values()].some((m) => sameMark(m, local))) {
            const copy = { ...local, id: allocate() }
            const payload = await parts.fromJson(mediaFirst(copy))
            const duplicate = id + '#' + copy.id
            remote.notes[duplicate] = base.notes[duplicate] = await parts.put(payload.blob, payload.ref)
            delta.revise(delta.book(id)!, copy)
            delta.result.copies++
          }
          if (!same) delta.revise(delta.book(id)!, incoming, here)
        }
      }
      if (remote.notes[key]) base.notes[key] = remote.notes[key]
    }
  }
  if (restore) {
    const plan = reconcile(
      rescued,
      rescued.map((row) => delta.book(row.id)!),
      'rescue',
    )
    delta.result.copies += plan.copies.size
    for (const [id, marks] of plan.changes) for (const mark of marks) delta.revise(delta.book(id)!, mark)
  }
}

async function prefs(parts: Parts, remote: Catalog, base: Catalog, restore: boolean, signal: AbortSignal) {
  const before = localSettings()
  const next = { ...before }
  for (const id of new Set([...Object.keys(remote.prefs), ...Object.keys(before)])) {
    signal.throwIfAborted()
    if (id !== 'global' && !/^(?:[a-f0-9]{64}|classic-\d+)$/.test(id)) continue
    const local = before[id],
      cloud = remote.prefs[id],
      seen = base.prefs[id]
    const clean = local ? portable(local) : undefined
    const item = clean ? await parts.fromJson(clean) : undefined
    if (restore) {
      if (cloud)
        next[id] = {
          ...(local ?? defaults),
          ...portable(await parts.json(cloud)),
        }
    } else if (!local) {
      if (!seen && cloud) next[id] = { ...defaults, ...portable(await parts.json(cloud)) }
    } else if (!cloud || sameAsset(cloud, seen)) {
      if (!sameAsset(cloud, item!.ref)) remote.prefs[id] = await parts.put(item!.blob, item!.ref)
    } else if (!sameAsset(cloud, item!.ref)) {
      const incoming = portable(await parts.json(cloud))
      // Local-only settings such as installed fonts or brightness never leave the device.
      if (seen && !sameAsset(seen, item!.ref)) {
        const previous = portable(await parts.json(seen))
        for (const [name, value] of Object.entries(clean!))
          if (value !== previous[name]) incoming[name] = value
        const merged = await parts.fromJson(portable({ ...local, ...incoming }))
        if (!sameAsset(merged.ref, cloud)) remote.prefs[id] = await parts.put(merged.blob, merged.ref)
      }
      next[id] = { ...local, ...incoming }
    }
    if (!restore && remote.prefs[id]) base.prefs[id] = remote.prefs[id]
  }
  return () => {
    if (json(before) === json(next)) return false
    if (json(localSettings()) !== json(before)) throw Error(conflict)
    saveSettings(next, before)
    return true
  }
}
const undoKey = 'latice-previous-synced-layout'
function saveSettings(next: PrefMap, before?: PrefMap) {
  const { global, ...books } = next
  const old = localStorage.getItem(globalPref)
  if (before) localStorage.setItem(undoKey, json(before))
  try {
    localStorage.setItem(globalPref, json(global))
    localStorage.setItem(bookPref, json(books))
  } catch (e) {
    if (old === null) localStorage.removeItem(globalPref)
    else localStorage.setItem(globalPref, old)
    throw e
  }
  window.dispatchEvent(new CustomEvent('latice-cloud-applied', { detail: { prefs: true } }))
}
export function undoSyncedPrefs() {
  const previous = readJson<PrefMap | null>(undoKey, null)
  if (!previous) return
  saveSettings(previous)
  localStorage.removeItem(undoKey)
  window.dispatchEvent(new Event('latice-library-saved'))
}

// A foreground poll can stop after one small index read when neither side
// has changed. Manual sync always rescans the local content.
let recent: { scope: string; point?: SavePoint; waiting: number } | undefined
export async function mirror(
  profile: Space,
  selection: Selection,
  signal: AbortSignal,
  report: Progress,
  point?: SavePoint,
  poll = false,
  decision?: InfoDecision,
) {
  const db = await lastSyncBase
  const key = matches(profile)
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted()
    const head = await points(profile)
    const current = point ?? head.versions[0]
    const scope = key + json(selection)
    if (
      poll &&
      !point &&
      current &&
      recent?.scope === scope &&
      sameAsset(current.catalog, recent.point?.catalog)
    )
      return {
        added: 0,
        notes: 0,
        copies: 0,
        changedPrefs: false,
        waiting: recent.waiting,
        conflicts: [] as InfoConflict[],
      }
    const base: Catalog = (await db.get('base', key)) ?? emptyCatalog()
    if (!current && Object.values(base).some((group) => Object.keys(group).length))
      throw Error('网盘中的同步目录已被移除，本机未更改。')
    const parts = new Parts(profile, signal, report)
    const remote = current ? catalogFields(await parts.json(current.catalog)) : emptyCatalog()
    parts.remember(remote)
    const local = new Map((selection.books || selection.notes ? await listBooks() : []).map((b) => [b.id, b]))
    if (!local.has(notebook.id)) local.set(notebook.id, notebook)
    const changes = new Changes(local)
    if (selection.books) await books(parts, remote, base, changes, !!point, signal, report, decision)
    if (selection.notes) await notes(parts, remote, base, changes, !!point, signal, report)
    const applyOrganizer = selection.notes ? await syncOrganizer(parts, remote, base, !!point) : undefined
    const settings = selection.prefs ? await prefs(parts, remote, base, !!point, signal) : undefined
    signal.throwIfAborted()
    let latest = current
    if (!point) {
      try {
        latest = (await parts.publish(remote, head)) || current
      } catch (e) {
        if (e instanceof CatalogChanged && attempt < 2) continue
        throw e
      }
    }
    signal.throwIfAborted()
    await changes.commit(signal)
    if (settings) changes.result.changedPrefs = settings()
    if (applyOrganizer) changes.result.organizer = applyOrganizer()
    if (!point) {
      await db.put('base', base, key)
      recent = { scope, point: latest, waiting: changes.result.waiting }
    } else recent = undefined
    return changes.result
  }
  throw Error('其他设备正在更新内容，稍后会自动重试。')
}
