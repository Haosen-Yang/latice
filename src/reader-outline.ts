import type { ContentsEntry, ParsedDocument } from './formats/common'

// Preserve spine indices for saved positions. A publisher may put several
// table-of-contents destinations (sometimes an entire book) in one XHTML file.
export function documentOutline(doc: ParsedDocument): ContentsEntry[] {
  const chapters = new Map<number, ContentsEntry[]>()
  for (const item of doc.toc ?? []) {
    const group = chapters.get(item.page)
    if (group) group.push(item)
    else chapters.set(item.page, [item])
  }
  return doc.chapters.flatMap((chapter, page) => chapters.get(page) ?? [{ title: chapter.title, page }])
}

export function currentEntry(outline: ContentsEntry[], chapter: number, flow: HTMLElement | null) {
  const entries = outline.filter((item) => item.page === chapter)
  let active = entries[0]
  if (!flow || entries.length < 2 || !entries.some((item) => item.anchor)) return active
  const anchors = new Map<string, Element>()
  for (const node of flow.querySelectorAll<HTMLElement>('[data-book-id]'))
    anchors.set(node.dataset.bookId!, node)
  const bounds =
    flow.dataset.pages === 'true' ? flow.getBoundingClientRect() : flow.parentElement!.getBoundingClientRect()
  for (const entry of entries) {
    const node = entry.anchor && anchors.get(entry.anchor)
    if (!node) continue
    const rect = node.getClientRects()[0]
    if (!rect) continue
    // Keep an anchor brought to 15% of the screen by useLocate selected.
    if (
      rect.left >= bounds.right ||
      (rect.left >= bounds.left - 2 && rect.top > bounds.top + bounds.height * 0.2)
    )
      break
    active = entry
  }
  return active
}
