import { openDB } from 'idb'
import type { Book } from './library'

const jsonSize = (value: unknown) => new Blob([JSON.stringify(value)]).size
const fileSize = (value: { bytes: ArrayBuffer } | Blob | ArrayBuffer | undefined) =>
  value instanceof Blob
    ? value.size
    : value instanceof ArrayBuffer
      ? value.byteLength
      : value?.bytes?.byteLength || 0
export type FileUsage = { id: string; size: number }
async function inspect() {
  // Opening a nonexistent database here could prevent the owning module's
  // first-run schema migration. Query optional stores only when they exist.
  const databases = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : []
  const names = new Set(databases.map((d) => d.name))
  const usage = { documents: 0, covers: 0, notes: 0, trash: 0, history: 0, snapshots: 0, appearance: 0 }
  const files: FileUsage[] = []
  const visit = async (name: string, store: string, apply: (value: any, key: IDBValidKey) => void) => {
    if (name !== 'moyu-library' && !names.has(name)) return
    const db = await openDB(name)
    try {
      if (!db.objectStoreNames.contains(store)) return
      const tx = db.transaction(store)
      for (let c = await tx.store.openCursor(); c; c = await c.continue()) apply(c.value, c.primaryKey)
      await tx.done
    } finally {
      db.close()
    }
  }
  await visit('moyu-library', 'originals', (value, key) => {
    const size = fileSize(value)
    usage.documents += size
    if (size) files.push({ id: String(key), size })
  })
  await visit('moyu-library', 'books', (book: Book) => {
    usage.covers += (book.cover?.length || 0) + (book.jacket?.length || 0)
    for (const mark of book.marks || []) usage.notes += jsonSize(mark)
    for (const row of book.trash || []) usage.trash += jsonSize(row)
  })
  await visit('moyu-library', 'revisions', (value) => {
    usage.history += jsonSize(value)
  })
  await visit('moyu-library', 'removed', (row) => {
    usage.trash += fileSize(row.original) + jsonSize(row.book)
  })
  await visit('latice-local-recovery', 'chunks', (value) => {
    usage.snapshots += fileSize(value)
  })
  await visit('latice-local-recovery', 'points', (value) => {
    usage.snapshots += jsonSize(value)
  })
  await visit('moyu-appearance', 'files', (value) => {
    usage.appearance += fileSize(value.data)
  })
  await visit('latice-appearance', 'images', (value) => {
    usage.appearance += value.source?.length || 0
  })
  files.sort((a, b) => b.size - a.size)
  return { usage, files, limited: typeof indexedDB.databases !== 'function' }
}
export type StorageReport = Awaited<ReturnType<typeof inspect>>
self.onmessage = () => {
  void inspect().then(
    (report) => self.postMessage({ report }),
    () => self.postMessage({ error: true }),
  )
}
