import { firstVisibleOffset, indexText, textOffset } from './page-anchors'
import { pageX, stride, lastPage } from './page-turn'

// Extend to a short phrase on the adjoining leaf. Endpoints remain ordinary
// DOM ranges, so adjusting, copying and saving keep working across the gutter.
export function phraseEdge(text: string, boundary: number, step: -1 | 1) {
  if (step > 0) {
    let end = boundary
    for (const ch of text.slice(boundary, boundary + 48)) {
      end += ch.length
      if (end - boundary >= 36 || (end > boundary + 1 && /[。；！？!?，,、\n]/u.test(ch))) break
    }
    return end
  }
  let start = boundary
  for (const ch of Array.from(text.slice(Math.max(0, boundary - 48), boundary)).reverse()) {
    if (boundary - start >= 36 || (start < boundary - 1 && /[。；！？!?，,、\n]/u.test(ch))) break
    start -= ch.length
  }
  return start
}

export function extendPage(flow: HTMLElement, range: Range, step: -1 | 1) {
  const body = flow.querySelector<HTMLElement>('article')
  const selection = window.getSelection()
  if (!body || !selection || !body.contains(range.commonAncestorContainer)) return '请重新选择正文'
  const axis = flow.dataset.vertical ? 'scrollTop' : 'scrollLeft'
  const pitch = stride(flow)
  const previous = flow[axis]
  const page = Math.round(Math.abs(previous) / pitch) + step
  if (page < 0 || page > lastPage(flow, pitch)) return '已到本章边界，可把下一段摘到同一篇随读笔记'
  const destination = pageX(flow, page, pitch)
  let keep = false
  try {
    if (step === 1) flow[axis] = destination
    const edge = firstVisibleOffset(flow)
    if (edge === undefined) return '这页没有可选的正文'
    if (step === -1) flow[axis] = destination
    const text = body.textContent || ''
    const start = textOffset(body, range.startContainer, range.startOffset)
    const end = textOffset(body, range.endContainer, range.endOffset)
    const cut = phraseEdge(text, edge, step)
    const a = step === -1 ? Math.min(cut, start) : start
    const b = step === 1 ? Math.max(cut, end) : end
    if (b - a > 2500) return '选文较长，请分段摘到同一篇随读笔记'
    const next = indexText(body)(text.slice(a, b), a)
    if (!next || next.collapsed) return '这页没有可选的正文'
    selection.removeAllRanges()
    selection.addRange(next)
    flow[axis] = destination
    keep = true
    flow.dispatchEvent(new Event('scroll'))
    return next
  } finally {
    if (!keep) flow[axis] = previous
  }
}
