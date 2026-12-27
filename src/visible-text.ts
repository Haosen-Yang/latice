import { textBody } from './page-anchors'

// Return an exclusive DOM text offset, using the same UTF-16 convention as
// bookmarks and citations. Query the actual screen only when opening the
// assistant. The final visible letter need not be at the bottom right
// (ragged verse, a short last page, images, or vertical CJK).
export function visibleTextEnd(flow: HTMLElement) {
  const article = textBody(flow, false)
  if (!article || !flow.parentElement) return 0
  const outer = flow.parentElement.getBoundingClientRect()
  const inner = flow.getBoundingClientRect()
  const left = Math.max(0, outer.left, inner.left)
  const top = Math.max(0, outer.top, inner.top)
  const right = Math.min(innerWidth, outer.right, inner.right)
  const verticalScroll = flow.dataset.vertical && flow.dataset.pages !== 'true'
  const bottom = Math.min(innerHeight, outer.bottom, verticalScroll ? outer.bottom : inner.bottom)
  const range = document.createRange()
  const nodes: { node: Text; start: number }[] = []
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  let node,
    offset = 0
  while ((node = walker.nextNode() as Text | null)) {
    if (node.length && node.data.trim()) nodes.push({ node, start: offset })
    offset += node.length
  }
  function intersects(text: Text, start: number) {
    range.setStart(text, start)
    range.setEnd(text, text.length)
    for (const rect of range.getClientRects()) {
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right > left + 1 &&
        rect.left < right - 1 &&
        rect.top < bottom - 1 &&
        rect.bottom > top + 1 &&
        (rect.top + rect.bottom) / 2 < bottom
      )
        return true
    }
    return false
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    const { node, start } = nodes[i]
    if (!intersects(node, 0)) continue
    let lo = 0,
      hi = node.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (intersects(node, mid)) lo = mid
      else hi = mid
    }
    if (hi < node.length && /[\udc00-\udfff]/.test(node.data[hi])) hi++
    return start + hi
  }
  return 0
}
