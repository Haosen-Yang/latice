import type { Position } from './library'
import { firstVisibleOffset } from './page-anchors'

// Called once the page has stopped moving, not in the animation loop.
// An illustrated page may have no text at all. Keep its percentage intact.
export function positionWithText(position: Position, flow: HTMLElement) {
  if (!position.ratio || position.textOffset !== undefined) return position
  const textOffset = firstVisibleOffset(flow)
  if (textOffset === undefined) return position
  return { ...position, textOffset }
}

// Select one character without allocating a flattened string of a long chapter.
function characterRect(flow: HTMLElement, offset: number) {
  const article = flow.querySelector('article')
  if (!article || !Number.isSafeInteger(offset) || offset < 0) return
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  let node
  while ((node = walker.nextNode())) {
    const length = (node as Text).length
    if (offset < length) {
      const range = document.createRange()
      range.setStart(node, offset)
      range.setEnd(node, offset + 1)
      const rect = range.getClientRects()[0]
      if (rect?.height) return rect
      return
    }
    offset -= length
  }
}

export function columnForOffset(flow: HTMLElement, offset: number, pitch: number) {
  const rect = characterRect(flow, offset)
  if (!rect || !pitch) return
  if (flow.dataset.vertical) {
    const start = flow.firstElementChild!.getBoundingClientRect().top
    return Math.floor((rect.top - start + 1) / pitch)
  }
  const box = flow.getBoundingClientRect()
  const dx = flow.dataset.reverse === 'true' ? box.right - rect.right : rect.left - box.left
  return Math.floor((dx + Math.abs(flow.scrollLeft) + 1) / pitch)
}

// Keep the saved character fixed across multiple reflows (fonts, images,
// rotation, resize and font-size steppers). Only a new user move replaces it.
export function reflowRatio(
  position: Position,
  flow: HTMLElement,
  view: HTMLElement,
  columns?: { pitch: number; last: number },
) {
  if (position.textOffset === undefined) return position.ratio
  if (columns) {
    const { pitch, last } = columns
    if (!last || !pitch) return position.ratio
    const page = columnForOffset(flow, position.textOffset, pitch)
    if (page === undefined) return position.ratio
    return Math.max(0, Math.min(page, last)) / last
  }
  const rect = characterRect(flow, position.textOffset)
  if (!rect) return position.ratio
  const extent = view.scrollHeight - view.clientHeight
  if (extent < 1) return position.ratio
  const top = rect.top - view.getBoundingClientRect().top + view.scrollTop
  const delta = top - position.ratio * extent
  // Avoid a small vertical jump on resume if the original line still straddles
  // the top of the viewport, including fractional scroll offsets.
  if (delta >= -rect.height * 0.75 && delta <= rect.height) return position.ratio
  return Math.max(0, Math.min(1, (top - 6) / extent))
}
