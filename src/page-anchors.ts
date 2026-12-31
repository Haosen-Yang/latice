import type { Mark, Position } from './library'
import type { OldOffsets } from './formats/common'
import type { Target } from './Find'

// Only the corrected Android copy of 山海经 carries this map. Lookup is
// read-only. Saved excerpts, note bodies and their revision histories stay intact.
function mappedPoint(table: OldOffsets, chapter: number, offset: number) {
  const row = table[chapter]
  if (!row?.length) return { chapter, offset }
  let low = 0,
    high = row.length
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (row[mid][0] > offset) high = mid
    else low = mid
  }
  const [start, current, section] = row[low]
  return { chapter: section ?? chapter, offset: current + (offset - start) }
}

export function resumeEdition(at: Position, table?: OldOffsets): Position {
  if (!table || at.edition || at.textOffset === undefined) return at
  const { chapter, offset } = mappedPoint(table, at.chapter, at.textOffset)
  return { ...at, chapter, textOffset: offset, edition: 2, percent: (chapter + at.ratio) / table.length }
}

export function markTarget(
  mark: Pick<Mark, 'at' | 'quote' | 'offset'>,
  table?: OldOffsets,
): Target | undefined {
  if (!mark.quote && mark.offset === undefined) return
  if (table && !mark.at.edition && mark.offset !== undefined) {
    const point = mappedPoint(table, mark.at.chapter, mark.offset)
    const end = mappedPoint(table, mark.at.chapter, mark.offset + mark.quote.replace(/\s/g, '').length)
    return {
      ...point,
      quote: mark.quote,
      pageAnchor: !mark.quote,
      mappedEnd: end.chapter === point.chapter ? end.offset : point.offset + 1,
    }
  }
  return { chapter: mark.at.chapter, offset: mark.offset ?? 0, quote: mark.quote, pageAnchor: !mark.quote }
}

export function isBookmark(mark: Mark) {
  return (
    !mark.note &&
    !mark.quote &&
    !mark.pdfInk &&
    !mark.ink?.length &&
    !mark.photos?.length &&
    !mark.links?.length &&
    !mark.sheets?.some((sheet) => sheet.photo)
  )
}

export function textBody(root: HTMLElement, pdf: boolean) {
  return root.querySelector<HTMLElement>(pdf ? '.moyu-pdf-text' : 'article')
}

export function textOffset(root: Node, node: Node, offset: number) {
  const before = document.createRange()
  before.selectNodeContents(root)
  before.setEnd(node, offset)
  return before.toString().length
}

// Read-only DOM ranges keep EPUB links, native selection and PDF text layers intact.
export function indexText(body: HTMLElement) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const spans: { node: Node; start: number; end: number }[] = []
  let text = '',
    node
  while ((node = walker.nextNode())) {
    const start = text.length
    text += node.textContent
    if (start < text.length) spans.push({ node, start, end: text.length })
  }
  // A page of ink can reference many distant words. The spans are ordered
  // by their exclusive text end, so locate each endpoint logarithmically.
  function containing(position: number) {
    let lo = 0,
      hi = spans.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (spans[mid].end <= position) lo = mid + 1
      else hi = mid
    }
    return spans[lo]
  }
  return (quote: string, offset = 0, mappedEnd?: number) => {
    let start = offset
    let end = offset + 1
    if (quote && mappedEnd !== undefined) {
      // A different sentence can use the same words. Honour the mapped
      // passage even if another literal match follows it in this chapter.
      const exact = quote.replace(/\s/g, '')
      const bound = Math.max(start + 1, Math.min(mappedEnd, text.length))
      end = text.startsWith(exact, start) ? start + exact.length : bound
    } else if (quote) {
      // Selection.toString() can insert line breaks or collapse whitespace across paragraphs.
      start = text.indexOf(quote, offset)
      if (start === -1) start = text.indexOf(quote)
      end = start + quote.length
      if (start < 0) {
        const wanted = quote.replace(/\s/g, '')
        if (!wanted) return
        const compact = text.replace(/\s/g, '')
        const hint = text.slice(0, offset).replace(/\s/g, '').length
        let pos = compact.indexOf(wanted, hint)
        if (pos < 0) pos = compact.indexOf(wanted)
        if (pos < 0) return
        let n = 0
        for (let i = 0; i < text.length; ++i) {
          if (/\s/.test(text[i])) continue
          if (n === pos) start = i
          if (++n === pos + wanted.length) {
            end = i + 1
            break
          }
        }
      }
    }
    if (/[\udc00-\udfff]/.test(text.charAt(start))) start--
    if (/[\udc00-\udfff]/.test(text.charAt(end))) end++
    const a = containing(start)
    const b = containing(end - 1)
    if (!a || !b) return
    const range = new Range()
    range.setStart(a.node, start - a.start)
    range.setEnd(b.node, end - b.start)
    return range
  }
}

function caret(body: HTMLElement, x: number, y: number) {
  const point = document.caretRangeFromPoint?.(x, y)
  if (!point || !body.contains(point.startContainer) || point.startContainer.nodeType !== Node.TEXT_NODE)
    return
  const node = point.startContainer as Text
  if (node.parentElement?.closest('rt,rp')) return
  let index = Math.min(point.startOffset, node.length - 1)
  if (/[\udc00-\udfff]/.test(node.data.charAt(index))) index--
  if (index < 0) return
  point.setStart(node, index)
  point.setEnd(node, index + (node.data.codePointAt(index)! > 0xffff ? 2 : 1))
  const rect = point.getBoundingClientRect()
  if (!rect.height || y < rect.top - 8 || y > rect.bottom + 8 || x < rect.left - 48 || x > rect.right + 48)
    return
  return { node, index, rect }
}

// Resolve the page edge only on save. Never walk the chapter during a swipe.
export function firstVisibleOffset(root: HTMLElement) {
  const body = textBody(root, false)
  // The caret probe below already rejects image-only pages. Flattening and
  // trimming the entire article here also reads the unopened hidden tail.
  if (!body?.hasChildNodes()) return
  const box = root.getBoundingClientRect()
  const viewport = root.parentElement!.getBoundingClientRect()
  const top = Math.max(box.top, viewport.top)
  const edge = viewport.bottom
  const bottom = root.dataset.vertical && root.dataset.pages !== 'true' ? edge : Math.min(box.bottom, edge)
  if (root.dataset.vertical) {
    const rtl = root.dataset.vertical === 'vertical-rl'
    // In scrolling mode two successive vertical pages can share the viewport.
    // Read the rightmost column on the page with the greater visible area.
    const starts = [top]
    if (root.dataset.pages !== 'true' && body.clientHeight > 0) {
      const height = body.clientHeight
      const pitch = height + (parseFloat(getComputedStyle(body).columnGap) || 32)
      const start = body.getBoundingClientRect().top
      const pageTop = start + Math.floor((top - start) / pitch) * pitch
      if (pageTop + height / 2 < top && pageTop + pitch < bottom)
        starts.unshift(Math.max(top, pageTop + pitch))
    }
    for (const begin of starts) {
      for (let dx = 8; dx < box.width; dx += 14) {
        const x = rtl ? box.right - dx : box.left + dx
        for (let y = begin + 8; y < bottom; y += 16) {
          const at = caret(body, x, y)
          if (
            at &&
            x >= at.rect.left - 3 &&
            x <= at.rect.right + 3 &&
            at.rect.bottom > begin &&
            at.rect.top < bottom
          )
            return textOffset(body, at.node, at.index)
        }
      }
    }
    return
  }
  for (let y = top + 8; y < bottom; y += 16) {
    for (const x of [box.left + 4, box.left + box.width * 0.35, box.left + box.width * 0.65]) {
      const at = caret(body, x, y)
      if (at && at.rect.bottom > top && at.rect.right > box.left && at.rect.left < box.right)
        return textOffset(body, at.node, at.index)
    }
  }
}

export function sentenceAt(root: HTMLElement, pdf: boolean, x: number, y: number) {
  const body = textBody(root, pdf)
  if (!body) return
  const at = caret(body, x, y)
  if (!at) return
  const block =
    at.node.parentElement?.closest(pdf ? 'span' : 'p,li,h1,h2,h3,h4,h5,h6,blockquote,td,figcaption,pre') ??
    at.node
  const text = block.textContent || ''
  const index = textOffset(block, at.node, at.index)
  const stop = /[。！？；!?\n]|[.](?=\s|$)/g
  let start = 0,
    end = text.length
  for (const match of text.matchAll(stop)) {
    if (match.index >= index) {
      end = match.index + 1
      break
    }
    start = match.index + 1
  }
  start = Math.max(start, index - 240)
  if (/[\udc00-\udfff]/.test(text.charAt(start))) start--
  end = Math.min(end, index + 241)
  if (/[\udc00-\udfff]/.test(text.charAt(end))) end++
  const raw = text.slice(start, end)
  const quote = raw.trim()
  if (quote)
    return {
      quote,
      offset: textOffset(body, at.node, at.index) - index + start + raw.length - raw.trimStart().length,
    }
}
