import type { Mark, Position } from './library'
import type { Stroke } from './notes/ink'
import { textOffset } from './page-anchors'
import { completeSlice } from './hanzi'
export type InkBase = { at: Position; offset: number; quote: string; x: number; y: number; label: string }
export function findInkBase(
  container: HTMLElement,
  x: number,
  y: number,
  place: Position,
  label: string,
  starts?: WeakMap<Text, number>,
): InkBase | undefined {
  const body = container.querySelector('article')
  if (!body) return
  // All stroke coordinates belong to the full reading pane, while the
  // article starts after the reading margin and the status inset.
  const parent = (container.closest('.reader') ?? container).getBoundingClientRect()
  for (const [dx, dy] of [
    [0, 0],
    [0, -12],
    [0, 12],
    [12, 0],
    [-12, 0],
    [28, -20],
    [-28, -20],
    [38, 22],
    [-38, 22],
    [0, 40],
    [0, -40],
  ]) {
    const r = document.caretRangeFromPoint?.(x + dx, y + dy)
    if (!r || r.startContainer.nodeType !== Node.TEXT_NODE || !body.contains(r.startContainer)) continue
    const node = r.startContainer as Text
    if (!node.data.trim()) continue
    let i = Math.min(r.startOffset, node.length - 1)
    if (/[\udc00-\udfff]/.test(node.data.charAt(i))) --i
    while (i > 0 && !node.data.charAt(i).trim()) i--
    if (i < 0 || !node.data.charAt(i).trim()) continue
    if (/[\udc00-\udfff]/.test(node.data.charAt(i))) --i
    if (i < 0) continue
    const quote = completeSlice(node.data, i, i + 18).trimEnd()
    r.setStart(node, i)
    r.setEnd(node, i + (node.data.codePointAt(i)! > 65535 ? 2 : 1))
    const ref = r.getBoundingClientRect()
    if (
      !ref.width ||
      !ref.height ||
      ref.left < parent.left - 2 ||
      ref.right > parent.right + 2 ||
      ref.bottom <= parent.top ||
      ref.top >= parent.bottom
    )
      continue
    // Reading a range from the start of a long chapter creates a string of
    // all preceding text. Reuse that prefix length within this writing session.
    let start = starts?.get(node)
    if (start === undefined) {
      start = textOffset(body, node, 0)
      starts?.set(node, start)
    }
    const offset = start + i
    return {
      at: { ...place, textOffset: offset },
      label,
      offset,
      quote,
      x: ref.left - parent.left,
      y: ref.top - parent.top,
    }
  }
}
// Keep small, neighbouring pen movements together (e.g. the strokes of a
// character). Independently mark distant words, even when the notes share
// one editing sheet. Origin is in CSS pixels until inkRecord normalises it.
export function adjacentPen(previous: Stroke | undefined, x: number, y: number) {
  const prior = previous?.margin
  if (
    prior &&
    !previous?.marker &&
    previous?.points.some(([px, py]) => Math.abs(px - x) <= 12 && Math.abs(py - y) <= 12)
  ) {
    return { ...prior }
  }
}
export function attachPen(base: InkBase, previous: Stroke | undefined, x: number, y: number) {
  return adjacentPen(previous, x, y) ?? { offset: base.offset, quote: base.quote, dx: -base.x, dy: -base.y }
}

// Snap only unmistakable straight highlighter sweeps. Keep a freehand arc,
// loop, or handwritten character as a normal editable vector stroke.
export function markerAxis(stroke: Stroke) {
  if (!stroke.marker || stroke.points.length < 2) return
  const [x, y] = stroke.points[0]
  const [tx, ty] = stroke.points.at(-1)!
  const horizontal = Math.abs(tx - x) > Math.abs(ty - y)
  const length = horizontal ? tx - x : ty - y
  if (Math.abs(length) < 36) return
  const tolerance = Math.max(5, Math.min(10, Math.abs(length) * 0.08))
  for (const [px, py] of stroke.points) {
    const along = (horizontal ? px - x : py - y) / length
    if (along < -0.1 || along > 1.1 || Math.abs(horizontal ? py - y : px - x) > tolerance) return
  }
  return horizontal ? 'x' : 'y'
}

export function markSpan(stroke: Stroke, end: InkBase, article: HTMLElement) {
  const start = stroke.margin
  if (!start || end.offset === start.offset || Math.abs(end.offset - start.offset) > 2400) return
  const from = Math.min(start.offset, end.offset)
  const to = Math.max(start.offset, end.offset)
  const body = article.textContent || ''
  const size = (body.codePointAt(to) ?? 0) > 65535 ? 2 : 1
  const span = body.slice(from, to + size)
  if (!span.trim() || Array.from(span).length < 2) return
  stroke.margin = {
    ...(from === end.offset ? { offset: end.offset, quote: end.quote, dx: -end.x, dy: -end.y } : start),
    end: to + size,
    span,
  }
}

export function inkRecord(base: InkBase, strokes: Stroke[], stamp: number): Mark {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const line of strokes)
    for (const [x, y] of line.points) {
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  // Center the ink on a regular 1000×600 sheet so every existing editor,
  // export and thumbnail can render and edit the same vector strokes.
  const maxWidth = strokes.reduce((width, line) => Math.max(width, line.width), 0)
  const scale = Math.max(0.18, maxWidth / 12, (right - left) / 942, (bottom - top) / 542)
  const x = (left + right) / 2 - 500 * scale,
    y = (top + bottom) / 2 - 300 * scale
  return {
    id: stamp,
    modifiedAt: stamp,
    at: base.at,
    label: base.label,
    note: '',
    quote: base.quote,
    offset: base.offset,
    marginInk: { dx: x - base.x, dy: y - base.y, scale },
    ink: strokes.map((line) => ({
      ...line,
      ...(line.margin ? { margin: { ...line.margin, dx: line.margin.dx + x, dy: line.margin.dy + y } } : {}),
      width: Math.min(12, Math.max(1, line.width / scale)),
      points: line.points.map(([px, py, p]) => [(px - x) / scale, (py - y) / scale, p]),
    })),
  }
}
