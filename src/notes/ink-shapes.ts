import type { Point } from './ink'
import { shapePoints, type Shape } from './ink-edit'

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
const segmentError = (p: Point, a: Point, b: Point) =>
  Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / distance(a, b)

// Only run after the tip rests. Test the entire trajectory, not just its endpoints.
export function heldShape(points: Point[], height: number, minSpan: number, free = false) {
  if (points.length < 2) return
  const first = points[0],
    last = points.at(-1)!
  let left = first[0],
    right = left,
    top = first[1],
    bottom = top,
    total = 0
  let far = 0,
    span = 0
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i]
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
    total += distance(points[i - 1], points[i])
    const d = distance(first, points[i])
    if (d > span) {
      span = d
      far = i
    }
  }
  if (span < minSpan) return
  const chord = distance(first, last)
  const make = (type: Shape, a: Point, b: Point) => ({
    type,
    points: shapePoints(type, a, b, height, free),
  })
  if (
    chord > span * 0.93 &&
    total < chord * 1.25 &&
    points.every((p) => segmentError(p, first, last) < Math.max(4, chord * 0.065))
  ) {
    const x = Math.abs(first[0] - last[0]) < chord * 0.075 ? first[0] : last[0]
    const y = Math.abs(first[1] - last[1]) < chord * 0.075 ? first[1] : last[1]
    return make('line', first, [x, y, 1])
  }
  // A one-stroke arrow leaves its tip on both sides of the shaft.
  const tip = points[far]
  if (
    chord >= span * 0.45 &&
    far < points.length - 2 &&
    total < 2.6 * span &&
    points.slice(0, far).every((p) => segmentError(p, first, tip) < span * 0.08)
  ) {
    let upper = 0,
      lower = 0
    for (const p of points.slice(far + 1)) {
      const x = p[0] - tip[0],
        y = p[1] - tip[1]
      const dx = (first[0] - tip[0]) / span,
        dy = (first[1] - tip[1]) / span
      const along = x * dx + y * dy,
        across = y * dx - x * dy
      if (along > 0.5 * span || along < -0.08 * span || Math.abs(across) > 0.4 * span) return
      if (along < 0.045 * span) continue
      upper = Math.max(upper, across)
      lower = Math.max(lower, -across)
    }
    if (Math.min(upper, lower) > 0.04 * span) return make('arrow', first, tip)
  }
  const w = right - left,
    h = bottom - top
  if (chord > span * 0.26 || Math.min(w, h) < minSpan * 0.5) return
  // Equal arclength weighting keeps a slow corner from dominating the fit.
  let oval = 0,
    box = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    // For four sparse sides the midpoint alone also lies on the ellipse.
    const weight = distance(a, b) / (2 * total)
    for (const t of [0.25, 0.75]) {
      const x = (2 * (a[0] + t * (b[0] - a[0]) - left)) / w - 1,
        y = (2 * (a[1] + t * (b[1] - a[1]) - top)) / h - 1
      oval += weight * Math.abs(Math.hypot(x, y) - 1)
      box += weight * (1 - Math.max(Math.abs(x), Math.abs(y)))
    }
  }
  const extent = total / (2 * (w + h))
  if (extent < 0.63 || extent > 1.36 || Math.min(box, oval) > 0.123) return
  const type = box < oval ? 'rectangle' : 'ellipse'
  if (type === 'ellipse' && Math.abs(w - h) / Math.max(w, h) < 0.135) {
    const r = Math.min(w, h) / 2,
      x = (left + right) / 2,
      y = (top + bottom) / 2
    return make(type, [x - r, y - r, 1], [x + r, y + r, 1])
  }
  return make(type, [left, top, 1], [right, bottom, 1])
}
