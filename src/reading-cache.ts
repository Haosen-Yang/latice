import type { ParsedDocument } from './formats/common'

// EPUB chapters have lazy HTML getters. Counting their strings would end up
// parsing the whole book on first open. Charge the backing archive instead.
export const archiveCost = new WeakMap<ParsedDocument, number>()
const recent = new Map<string, { doc: ParsedDocument; cost: number }>()

// Only release the reopen cache. The current reader still owns its document,
// so a memory signal cannot discard annotations or change the visible page.
if (import.meta.env.MODE === 'android' && typeof window !== 'undefined') {
  window.addEventListener('latice-memory-pressure', () => recent.clear())
}

export function recentDocument(id: string) {
  const item = recent.get(id)
  if (!item) return
  recent.delete(id)
  recent.set(id, item)
  return item.doc
}
export function forgetDocument(id: string) {
  recent.delete(id)
}
export function rememberDocument(id: string, doc: ParsedDocument) {
  const cost =
    archiveCost.get(doc) ?? 2 * doc.chapters.reduce((size, c) => size + c.html.length, doc.cover?.length || 0)
  const budget = (androidLimited() ? 6 : 20) * 1024 * 1024
  if (cost > budget) return
  recent.delete(id)
  let used = cost
  for (const item of recent.values()) used += item.cost
  for (const [old, item] of recent) {
    if (recent.size < 3 && used <= budget) break
    used -= item.cost
    recent.delete(old)
  }
  recent.set(id, { doc, cost })
}
function androidLimited() {
  return import.meta.env.MODE === 'android' && document.documentElement.dataset.limited
}
