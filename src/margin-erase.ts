import type { PagePin } from './highlights'
import type { Book, Mark } from './library'
import { touches, type Point, type Stroke } from './notes/ink'
import { extent, visible, type Frame } from './notes/board-view'

export type Erased = ReadonlyMap<Mark, ReadonlySet<number>>
export const none: Erased = new Map()
type Target = { mark: Mark; index: number } & (
  { bands: DOMRect[] } | { stroke: Stroke; left: number; top: number; scale: number; box: Frame }
)
export const radius = 12

// A stationary finger should not force a copy of the sheet. The stroke
// bounds are cached only for completed (immutable) lines.
export function erasePending(lines: Stroke[], p: Point, from = p) {
  const sweep = {
    x: Math.min(p[0], from[0]) - radius,
    y: Math.min(p[1], from[1]) - radius,
    w: Math.abs(p[0] - from[0]) + 2 * radius,
    h: Math.abs(p[1] - from[1]) + 2 * radius,
  }
  let next: Stroke[] | undefined
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.locked && !line.text && visible(line, sweep) && touches(line, p, from, radius))
      next ??= lines.slice(0, i)
    else next?.push(line)
  }
  return next ?? lines
}

// Build hit geometry once per eraser gesture, in viewport CSS pixels.
// Locked strokes and ink from another sheet are not on this page.
export function savedTargets(pins: PagePin[]): Target[] {
  const targets: Target[] = []
  for (const { mark, rects, inkRects } of pins) {
    const shape = mark.marginInk
    if (!shape || !(shape.scale > 0 && shape.scale <= 5)) continue
    mark.ink?.forEach((stroke, index) => {
      if (stroke.locked || stroke.sheet || stroke.text) return
      const own = inkRects?.[index]
      const boxes = own ?? rects
      if (!boxes.length) return
      if (own && stroke.marker && stroke.margin?.span) {
        targets.push({ mark, index, bands: own })
        return
      }
      const at = own && stroke.margin ? stroke.margin : shape
      const left = boxes[0].left + at.dx
      const top = boxes[0].top + at.dy
      const bounds = extent(stroke)
      const scale = shape.scale
      targets.push({
        mark,
        index,
        stroke,
        left,
        top,
        scale,
        box: {
          x: left + bounds.x * scale,
          y: top + bounds.y * scale,
          w: bounds.w * scale,
          h: bounds.h * scale,
        },
      })
    })
  }
  return targets
}

// Reflowed highlighter bands are rectangles, including on vertical pages.
// Test the sweep against the two coordinate axes and its own normal.
function crossesBand(a: Point, b: Point, box: DOMRect) {
  const left = box.left - 5,
    right = box.right + 5
  const top = box.top - 5,
    bottom = box.bottom + 5
  if (
    Math.max(a[0], b[0]) < left ||
    Math.min(a[0], b[0]) > right ||
    Math.max(a[1], b[1]) < top ||
    Math.min(a[1], b[1]) > bottom
  )
    return false
  const nx = a[1] - b[1],
    ny = b[0] - a[0]
  return (
    Math.abs(nx * (left + right - 2 * a[0]) + ny * (top + bottom - 2 * a[1])) <=
    Math.abs(nx) * (right - left) + Math.abs(ny) * (bottom - top)
  )
}

export function eraseSaved(mask: Erased, targets: Target[], p: Point, from = p) {
  let touched: Map<Mark, Set<number>> | undefined
  const x0 = Math.min(p[0], from[0]) - radius,
    x1 = Math.max(p[0], from[0]) + radius
  const y0 = Math.min(p[1], from[1]) - radius,
    y1 = Math.max(p[1], from[1]) + radius
  for (const target of targets) {
    const { mark, index } = target
    const prior = mask.get(mark)
    if (prior?.has(index)) continue
    if ('bands' in target) {
      if (!target.bands.some((b) => crossesBand(from, p, b))) continue
    } else {
      // Transform the two eraser samples, never thousands of stroke points.
      const { box, stroke, left, top, scale } = target
      if (box.x > x1 || box.y > y1 || box.x + box.w < x0 || box.y + box.h < y0) continue
      const local = (point: Point): Point => [(point[0] - left) / scale, (point[1] - top) / scale, 1]
      const to = local(p)
      if (!touches(stroke, to, from === p ? to : local(from), radius / scale)) continue
    }
    touched ??= new Map()
    const removed = touched.get(mark) ?? new Set(prior)
    removed.add(index)
    touched.set(mark, removed)
  }
  if (!touched) return mask
  const result = new Map(mask)
  for (const [mark, indices] of touched) result.set(mark, indices)
  return result
}

// Merge with the latest book in one IndexedDB transaction. Losing another
// pen's edits is worse than refusing to erase stale geometry. Each original
// remains recoverable in note history or the existing recently-deleted list.
export function applyEraser(current: Book, mask: Erased, stamp: number): Book {
  if (!mask.size) return current
  const originals = new Map(Array.from(mask.keys(), (m) => [m.id, m]))
  const marks: Mark[] = []
  const trash = [...(current.trash || [])]
  for (const saved of current.marks || []) {
    const prior = originals.get(saved.id)
    if (!prior) {
      marks.push(saved)
      continue
    }
    if (saved.modifiedAt !== prior.modifiedAt || JSON.stringify(saved.ink) !== JSON.stringify(prior.ink)) {
      throw Error('笔迹已更新，请在原页重新擦除')
    }
    originals.delete(saved.id)
    const removed = mask.get(prior)!
    const ink = saved.ink?.filter((_, i) => !removed.has(i))
    const other =
      saved.note.trim() ||
      saved.color ||
      saved.photos?.length ||
      saved.links?.length ||
      saved.sheets?.length ||
      saved.folder ||
      saved.pinned
    // Pure margin notes have no separate highlighted quotation. If their
    // starting stroke was removed, move the return link to the first survivor.
    const first = removed.has(0) && !saved.color && !saved.note.trim() ? ink?.[0]?.margin : undefined
    if (!ink?.length && !other) trash.unshift({ mark: saved, deletedAt: stamp })
    else
      marks.push({
        ...saved,
        ...(first
          ? {
              offset: first.offset,
              quote: first.quote,
              at: { ...saved.at, textOffset: first.offset },
            }
          : {}),
        modifiedAt: Math.max((saved.modifiedAt ?? 0) + 1, stamp),
        ink: ink?.length ? ink : undefined,
        marginInk:
          first && saved.marginInk
            ? { ...saved.marginInk, dx: first.dx, dy: first.dy }
            : ink?.length
              ? saved.marginInk
              : undefined,
      })
  }
  if (originals.size) throw Error('笔迹位置已更改，请重新打开书页')
  return { ...current, marks, trash }
}
