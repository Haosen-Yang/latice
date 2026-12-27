import { type Point, type InkSheet, type Stroke, width, sheetHeight, touches } from './ink'
import { layerOf } from './ink-layers'
export type Shape = 'line' | 'arrow' | 'rectangle' | 'ellipse'
export type Tool = 'pen' | 'marker' | 'erase' | 'partial' | 'lasso' | Shape
export const sheetCount = (ink: Stroke[], sheets?: InkSheet[]) =>
  ink.reduce((count, s) => Math.max(count, 1 + (s.sheet ?? 0)), sheets?.length || 1)
export const sheetAt = (ink: Stroke[], page: number) => ink.filter((s) => (s.sheet ?? 0) === page)
export const limit = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export function shapePoints(mode: Shape, a: Point, b: Point, height = 600, free = false): Point[] {
  const point = (x: number, y: number): Point =>
    free ? [x, y, 1] : [limit(x, 0, width), limit(y, 0, height), 1]
  const [x, y] = a,
    [ex, ey] = b,
    dx = ex - x,
    dy = ey - y
  const from = point(x, y),
    to = point(ex, ey)
  if (mode === 'rectangle') return [from, point(ex, y), to, point(x, ey), from]
  if (mode === 'ellipse')
    return Array.from({ length: 81 }, (_, i) =>
      point(
        x + (dx * (1 + Math.cos((i * Math.PI) / 40))) / 2,
        y + (dy * (1 + Math.sin((i * Math.PI) / 40))) / 2,
      ),
    )
  if (mode === 'arrow') {
    const angle = Math.atan2(dy, dx),
      length = Math.min(36, Math.hypot(dy, dx) * 0.32)
    const wing = (offset: number) =>
      point(ex - length * Math.cos(angle + offset), ey - length * Math.sin(angle + offset))
    return [from, to, wing(-0.47), to, wing(0.47)]
  }
  return [from, to]
}
export function bounds(lines: Pick<Stroke, 'points'>[]) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const s of lines)
    for (const [x, y] of s.points) {
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  return { left, top, right, bottom }
}
// Rotate around the selection centre. The usual bounded transform then fits
// the group inside the page without clipping individual pen samples.
export function rotateInk(lines: Stroke[], degrees: number, free = false): Stroke[] {
  if (!lines.length || !degrees || lines.some((s) => s.text)) return lines
  const b = bounds(lines)
  const cx = (b.left + b.right) / 2,
    cy = (b.top + b.bottom) / 2
  const angle = (degrees * Math.PI) / 180
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  return transform(
    lines.map((s) => ({
      ...s,
      points: s.points.map(([x, y, p]): Point => [
        cx + (x - cx) * cos - (y - cy) * sin,
        cy + (x - cx) * sin + (y - cy) * cos,
        p,
      ]),
    })),
    0,
    0,
    1,
    free,
  )
}
export function transform(lines: Stroke[], x: number, y: number, amount = 1, free = false): Stroke[] {
  const { left, right, top, bottom } = bounds(lines)
  const height = sheetHeight(lines)
  const cx = (left + right) / 2,
    cy = (top + bottom) / 2
  // A text box has a portable 1400-unit height limit even on an unbounded canvas.
  const textLimit =
    free && amount > 1
      ? lines.reduce(
          (max, s) => (s.text ? Math.min(max, 1400 / Math.max(1, s.points[1][1] - s.points[0][1])) : max),
          amount,
        )
      : amount
  const k = free
    ? textLimit
    : Math.min(amount, width / Math.max(1, right - left), height / Math.max(1, bottom - top))
  const dx = free ? x : limit(x, (cx - left) * k - cx, width - cx - (right - cx) * k)
  const dy = free ? y : limit(y, (cy - top) * k - cy, height - cy - (bottom - cy) * k)
  return lines.map((s) => ({
    ...s,
    points: s.points.map(([px, py, force]) => [
      free ? cx + dx + (px - cx) * k : limit(cx + dx + (px - cx) * k, 0, width),
      free ? cy + dy + (py - cy) * k : limit(cy + dy + (py - cy) * k, 0, height),
      force,
    ]),
  }))
}
export function lasso(lines: Stroke[], path: Point[]) {
  if (!path.length) return []
  const [x, y] = path[0]
  if (path.every((p) => Math.abs(p[0] - x) + Math.abs(p[1] - y) < 12)) {
    // Pick the topmost object at the tip, even between distant samples.
    for (let index = lines.length - 1; index >= 0; index--) {
      const s = lines[index]
      if (!s.text) {
        if (touches(s, path[0])) return [s]
        continue
      }
      const [[left, top], [right, bottom]] = s.points
      if (x >= left && x <= right && y >= top && y <= bottom) return [s]
    }
    return []
  }
  if (path.length < 3) return []
  const inside = ([x, y]: Point) => {
    let hit = false
    for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
      const [ax, ay] = path[i],
        [bx, by] = path[j]
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit
    }
    return hit
  }
  const area = bounds([{ points: path }])
  return lines.filter((s) => {
    let box = boxes.get(s)
    if (!box) {
      box = bounds([s])
      boxes.set(s, box)
    }
    if (area.bottom < box.top || area.top > box.bottom || area.right < box.left || area.left > box.right)
      return false
    if (s.points.some(inside)) return true
    if (s.text) return inside([(box.left + box.right) / 2, (box.top + box.bottom) / 2, 1])
    // A straight shape may have only two samples outside the loop.
    // Select it when the segment crosses the lasso.
    for (let i = 1; i < s.points.length; i++) {
      const a = s.points[i - 1],
        b = s.points[i]
      if (
        Math.max(a[0], b[0]) < area.left ||
        Math.min(a[0], b[0]) > area.right ||
        Math.max(a[1], b[1]) < area.top ||
        Math.min(a[1], b[1]) > area.bottom
      )
        continue
      const cross = (p: Point, q: Point, r: Point) =>
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
      for (let j = 0, k = path.length - 1; j < path.length; k = j++) {
        const c = path[j],
          d = path[k]
        if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true
      }
    }
    return false
  })
}

// Cut a polyline at the circle intersections. Even a two-point straight line can
// be erased in the middle. Interpolate pressure at both ends of the gap.
// Only finished strokes are tested. Editing creates a new object for each changed stroke.
const boxes = new WeakMap<Stroke, ReturnType<typeof bounds>>()
export function eraseAt(
  lines: Stroke[],
  [cx, cy]: Point,
  size: number,
  whole: boolean,
  active?: string,
): Stroke[] {
  let edited = false
  const next: Stroke[] = []
  for (const s of lines) {
    if (s.locked || (active && layerOf(s) !== active)) {
      next.push(s)
      continue
    }
    const pts = s.points
    const r = size + s.width * (s.marker ? 2 : 0.5),
      r2 = r * r
    const outside = ([x, y]: Point) => (x - cx) ** 2 + (y - cy) ** 2 > r2
    let box = boxes.get(s)
    if (!box) {
      box = bounds([s])
      boxes.set(s, box)
    }
    if (cx + r < box.left || cx - r > box.right || cy + r < box.top || cy - r > box.bottom) {
      next.push(s)
      continue
    }
    // Text blocks stay atomic. Use lasso to edit or remove one instead of
    // losing a paragraph while erasing a stray pencil mark on top.
    if (s.text) {
      next.push(s)
      continue
    }
    let hit = !outside(pts[0])
    let part: Point[] = hit || whole ? [] : [pts[0]]
    const pieces: Stroke[] = []
    for (let i = 1; i < pts.length; i++) {
      if (hit && whole) break
      const a = pts[i - 1],
        b = pts[i],
        dx = b[0] - a[0],
        dy = b[1] - a[1]
      const len = dx * dx + dy * dy
      const qx = a[0] - cx,
        qy = a[1] - cy
      const start = len ? -(qx * dx + qy * dy) / len : 0
      const nearest = limit(start, 0, 1)
      if ((qx + dx * nearest) ** 2 + (qy + dy * nearest) ** 2 >= r2) {
        if (!whole) part.push(b)
        continue
      }
      hit = true
      if (whole) break
      const half = Math.sqrt(Math.max(0, (r2 - (qx + dx * start) ** 2 - (qy + dy * start) ** 2) / (len || 1)))
      const at = (t: number): Point => [a[0] + dx * t, a[1] + dy * t, a[2] + (b[2] - a[2]) * t]
      if (part.length) {
        part.push(at(limit(start - half, 0, 1)))
        pieces.push({ ...s, points: part })
        part = []
      }
      if (outside(b)) part = [at(limit(start + half, 0, 1)), b]
    }
    if (!hit) {
      next.push(s)
      continue
    }
    edited = true
    if (!whole) {
      next.push(...pieces)
      if (part.length) next.push({ ...s, points: part })
    }
  }
  return edited ? next : lines
}

// Keep z-order even if individual items were selected in reverse order.
// Tapping a member toggles it out; circling new strokes extends the group.
export function mergePick(lines: Stroke[], current: Stroke[], picked: Stroke[], tap: boolean) {
  const chosen = new Set(current)
  for (const s of picked) {
    if (tap && chosen.has(s)) chosen.delete(s)
    else chosen.add(s)
  }
  return lines.filter((s) => chosen.has(s) && !s.locked)
}

export type AlignMode = 'left' | 'center' | 'top' | 'middle' | 'across' | 'down'
export function alignPicked(lines: Stroke[], mode: AlignMode) {
  if (lines.length < 2 || lines.some((s) => s.locked)) return lines
  const horizontal = mode === 'left' || mode === 'center' || mode === 'across'
  const distributed = mode === 'across' || mode === 'down'
  const parts = lines.map((s) => {
    const b = bounds([s])
    const lo = horizontal ? b.left : b.top
    const hi = horizontal ? b.right : b.bottom
    return { s, lo, hi, size: hi - lo }
  })
  const b = bounds(lines),
    lo = horizontal ? b.left : b.top,
    hi = horizontal ? b.right : b.bottom
  const positions = new Map<Stroke, number>()
  if (distributed) {
    if (parts.length < 3) return lines
    const step = (hi - lo - parts.reduce((n, p) => n + p.size, 0)) / (parts.length - 1)
    if (step < 0) return lines
    let cursor = lo
    for (const part of parts.sort((a, b) => a.lo - b.lo)) {
      positions.set(part.s, cursor - part.lo)
      cursor += part.size + step
    }
  }
  return lines.map((s, i) => {
    const p = parts[i]
    const delta = distributed
      ? positions.get(s)!
      : mode === 'left' || mode === 'top'
        ? lo - p.lo
        : (lo + hi - p.lo - p.hi) / 2
    if (Math.abs(delta) < 0.001) return s
    return {
      ...s,
      points: s.points.map(([x, y, pressure]): Point =>
        horizontal ? [x + delta, y, pressure] : [x, y + delta, pressure],
      ),
    }
  })
}
