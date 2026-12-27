import { libraryWrite, readJson, shelfChanges, type Book, type Mark } from '../library'

// Keep empty notebooks available between sessions. Existing notes also carry their
// folder name so restoring a backup does not depend on this device's registry.
const key = 'latice-note-folders'
export function savedFolders(): string[] {
  return readJson<string[]>(key, [])
}
function store(names: string[]) {
  localStorage.setItem(key, JSON.stringify(Array.from(new Set(names))))
  window.dispatchEvent(new Event('latice-library-saved'))
}
export const includesFolder = (folder: string | undefined, parent: string) =>
  (folder || '') === parent || !!(parent && folder?.startsWith(parent + '/'))
export function folderPath(name: string) {
  const parts = name.split('/')
  return parts.map((_, i) => parts.slice(0, i + 1).join('/')).filter(Boolean)
}
export function validName(name: string) {
  return !!name && name.length <= 40 && name.split('/').every((item) => item.trim() === item && !!item)
}
export function renamed(folder: string | undefined, from: string, to: string) {
  if (!folder || !includesFolder(folder, from)) return folder
  return to ? to + folder.slice(from.length) : undefined
}
export function rememberFolder(folder: string) {
  const names = savedFolders()
  if (folder && !names.includes(folder)) store([...names, ...folderPath(folder)])
}

export async function changeNotebook(from: string, to: string, update: (b: Book) => void) {
  if (!from) {
    rememberFolder(to)
    return
  }
  if (to === from) return
  if (to.startsWith(from + '/')) throw new Error('请将笔记本移到其他目录。')
  const db = await libraryWrite()
  const books = db.objectStore('books')
  const current = await books.getAll()
  const updated: Book[] = []
  const moved = (m: Mark) => {
    const folder = renamed(m.folder, from, to)
    if (folder === m.folder) return m
    if (folder && folder.length > 40) throw new Error('包含子笔记本的完整名称最多 40 字。')
    return { ...m, folder, modifiedAt: Date.now() }
  }
  // A recovered note should follow a rename, never recreate a removed folder.
  for (const book of current) {
    if (
      !book.marks?.some((m) => includesFolder(m.folder, from)) &&
      !book.trash?.some((item) => includesFolder(item.mark.folder, from))
    )
      continue
    updated.push({
      ...book,
      marks: book.marks?.map(moved),
      trash: book.trash?.map((item) => ({ ...item, mark: moved(item.mark) })),
    })
  }
  await Promise.all([...updated.map((b) => books.put(b)), db.done])
  updated.forEach(update)
  shelfChanges?.postMessage('changed')
  const saved = savedFolders()
    .map((name) => renamed(name, from, to))
    .filter((name): name is string => !!name)
  store([...saved, ...folderPath(to)])
}
