import type { Chapter, ContentsEntry } from './common'

// Add anchors only after Mammoth markup has gone through cleanMarkup. Chapter
// boundaries and the text used by bookmarks never change for a deeper heading.
export function wordOutline(chapters: Chapter[]) {
  const toc: ContentsEntry[] = []
  for (const [page, section] of chapters.entries()) {
    if (!/<h[1-6](?:\s|>)/i.test(section.html)) continue
    const template = document.createElement('template')
    template.innerHTML = section.html
    const headings = [...template.content.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(
      (h) => !h.closest('table,aside,[data-note-body]') && h.textContent?.trim(),
    )
    if (!headings.length) continue
    const used = new Set(
      Array.from(template.content.querySelectorAll('[data-book-id]'), (h) => h.getAttribute('data-book-id')),
    )
    const numbers = headings.map((h) => Number(h.localName.at(-1)))
    const base = Math.min(...numbers.slice(0, 4000))
    if (headings[0] !== template.content.firstElementChild) toc.push({ title: section.title, page })
    for (const [index, h] of headings.entries()) {
      if (toc.length >= 12000) break
      const title = h.textContent!.trim().replace(/\s+/g, ' ').slice(0, 150)
      let anchor = h.getAttribute('data-book-id')
      if (!anchor) {
        anchor = 'word-heading-' + page + '-' + index
        while (used.has(anchor)) anchor += '-'
        h.setAttribute('data-book-id', anchor)
        used.add(anchor)
      }
      toc.push({ title, page, anchor, depth: Math.max(0, numbers[index] - base) })
    }
    section.html = template.innerHTML
    if (toc.length >= 12000) break
  }
  return toc.length ? toc : undefined
}
