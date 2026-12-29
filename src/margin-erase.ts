import type { PagePin } from './highlights'
import type { Book, Mark } from './library'
import { touches, type Point, type Stroke } from './notes/ink'

export type Erased = ReadonlyMap<Mark, ReadonlySet<number>>
export const none: Erased = new Map()
type Target = { mark: Mark; index: number; bands?: DOMRect[]; stroke?: Stroke }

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
      targets.push({
        mark,
        index,
        stroke: {
          ...stroke,
          width: stroke.width * shape.scale,
          points: stroke.points.map(([x, y, p]) => [x * shape.scale + left, y * shape.scale + top, p]),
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
  let result = mask
  for (const { mark, index, bands, stroke } of targets) {
    const prior = result.get(mark)
    if (prior?.has(index)) continue
    const hit = bands?.some((b) => crossesBand(from, p, b)) || (stroke && touches(stroke, p, from))
    if (hit) {
      const next = new Map(result)
      next.set(mark, new Set(prior).add(index))
      result = next
    }
  }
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
