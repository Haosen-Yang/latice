import { archiveCost } from '../reading-cache'
import type { Chapter, ParsedDocument } from './common'
import { prepareEpub } from './ebooks'
import type { unpackEpub } from './epub-archive'
let pressure = 0
if (import.meta.env.MODE === 'android' && typeof window !== 'undefined')
  window.addEventListener('latice-memory-pressure', () => {
    pressure++
  })

// Keep the existing synchronous chapter API for navigation, search, speech,
// and export. Only a request for body HTML pays for sanitisation and images.
export function openMobileEpub(
  files: ReturnType<typeof unpackEpub>,
  fallback: string,
  start = 0,
): ParsedDocument {
  const book = prepareEpub(files, fallback)
  const loaded = new Map<number, Chapter>()
  const titles: string[] = []
  let cost = 0
  let generation = pressure
  const writing = new Map<number, Chapter['writing']>()
  function chapter(i: number): Chapter {
    const cached = loaded.get(i)
    if (generation !== pressure) {
      generation = pressure
      loaded.clear()
      cost = cached?.html.length || 0
    }
    if (cached) {
      // Keep the visible chapter hot even if a neighbouring page is being
      // preloaded or a search is scanning other parts of the book.
      loaded.delete(i)
      loaded.set(i, cached)
      return cached
    }
    const item = book.add(i, false)
    titles[i] = item.title
    writing.set(i, item.writing)
    // Bound memory for sequential full-text searches in illustrated books.
    loaded.set(i, item)
    cost += item.html.length
    for (const [index, old] of loaded) {
      if (loaded.size === 1 || (loaded.size <= 12 && cost <= 1024 * 1024)) break
      loaded.delete(index)
      cost -= old.html.length
    }
    return item
  }
  const at = start >= 0 && start < book.length && Number.isInteger(start) ? start : 0
  if (book.length) chapter(at)
  // Preserve source indexes (and therefore saved positions), even if an
  // empty frontispiece precedes the first readable section.
  for (let i = 0; i < book.length && book.empty(); i++) if (i !== at) chapter(i)
  if (book.empty()) throw new Error('EPUB 中没有可读取的章节，请检查文件是否完整或受保护。')
  const info = book.finish()
  const doc: ParsedDocument = {
    ...info,
    chapters: Array.from({ length: book.length }, (_, i) => ({
      get title() {
        return titles[i] ?? (titles[i] = book.titleAt(i) || '第 ' + (i + 1) + ' 节')
      },
      get html() {
        return chapter(i).html
      },
      get writing() {
        return writing.has(i) ? writing.get(i) : chapter(i).writing
      },
    })),
  }
  let bytes = 0
  for (const path in files) bytes += files[path].byteLength
  archiveCost.set(doc, bytes + (doc.cover?.length || 0) + 2 * 1024 * 1024)
  return doc
}
