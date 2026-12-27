import { limit, sheetAt, transform } from './ink-edit'
import { independentCopies } from './ink-objects'
import { arrange, type PageState } from './leaf-order'
import { maxSheets, width, type Point, type Stroke } from './ink'
import { addToLayer, layerOf } from './ink-layers'

export function transferSelection(state: PageState, items: Stroke[], dest: number, copy: boolean) {
  if (
    !items.length ||
    dest === state.page ||
    dest < 0 ||
    dest >= maxSheets ||
    dest > state.sheets.length ||
    items.some((s) => s.locked || layerOf(s) !== layerOf(items[0]))
  )
    return
  const selection = new Set(items)
  if (
    items.some((s) => (s.sheet ?? 0) !== state.page) ||
    state.ink.filter((s) => selection.has(s)).length !== selection.size
  )
    return
  const layers = sheetAt(state.ink, dest)
  const layer = layerOf(items[0])
  if (layers.some((s) => layerOf(s) === layer && s.locked)) return
  const pages = dest === state.sheets.length ? arrange(state, 'append').sheets : state.sheets
  const { paper, tint, portrait } = pages[dest]
  // Duplicating an entire sheet keeps group IDs local to each sheet.
  // Moving its strokes back must not silently merge the two objects.
  const destinationGroups = new Set(layers.map((s) => s.group).filter(Boolean))
  const collide = items.some((s) => s.group && destinationGroups.has(s.group))
  const originals = (copy || collide ? independentCopies(items) : items).map((s) => ({
    ...s,
    sheet: dest,
    paper,
    tint,
    portrait,
  }))
  const fitted = transform(originals, 0, 0, 1, pages[dest].board)
  const remaining = state.ink.filter((s) => (s.sheet ?? 0) !== dest && (copy || !selection.has(s)))
  return {
    page: dest,
    sheets: pages,
    ink: [...remaining, ...addToLayer(layers, layer, fitted)],
    selected: fitted,
  }
}

export type Guide = { x: number; y: number; angle: number }
// Project onto the straightedge and clamp distance along it. Clamping x/y
// independently would create a bend where the stroke meets the edge of paper.
export function alongGuide(p: Point, guide: Guide, height: number, free = false): Point {
  const angle = (guide.angle * Math.PI) / 180
  const a = Math.cos(angle),
    b = Math.sin(angle)
  const t = (p[0] - guide.x) * a + (p[1] - guide.y) * b
  if (free) return [guide.x + t * a, guide.y + t * b, p[2]]
  const cap = (start: number, size: number, c: number) =>
    Math.abs(c) < 1e-8 ? Infinity : c < 0 ? -start / c : (size - start) / c
  const hi = Math.min(cap(guide.x, width, a), cap(guide.y, height, b))
  const lo = -Math.min(cap(guide.x, width, -a), cap(guide.y, height, -b))
  const length = limit(t, lo, hi)
  return [limit(guide.x + length * a, 0, width), limit(guide.y + length * b, 0, height), p[2]]
}
export function meetsGuide(p: Point, g: Guide, height: number, scale: number, free = false) {
  const next = alongGuide(p, g, height, free)
  return Math.hypot(next[0] - p[0], next[1] - p[1]) * scale <= 22
}
