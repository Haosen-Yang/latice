import { bounds } from './ink-edit'
import type { Stroke } from './ink'

export type Example = { text: string; path: number[] }
const key = 'latice-user-ink'
export function examples(): Example[] {
  try {
    const rows: Example[] = JSON.parse(localStorage.getItem(key) || '[]')
    return rows
      .filter(
        (e) =>
          typeof e.text === 'string' &&
          Array.isArray(e.path) &&
          e.path.length <= 800 &&
          e.path.every(Number.isFinite),
      )
      .slice(0, 180)
  } catch {
    return []
  }
}

// Normalize each stroke separately by arc length. Two pens may deliver
// completely different sample rates for the same handwriting.
export function signature(ink: Stroke[]) {
  if (!ink.length || ink.length > 50 || ink.some((s) => s.text || !s.points.length)) return
  const b = bounds(ink),
    span = Math.max(b.right - b.left, b.bottom - b.top)
  if (span < 2) return
  const path: number[] = []
  for (const { points } of ink) {
    let length = 0
    const arc = points.map(([x, y], i) => {
      if (i) length += Math.hypot(x - points[i - 1][0], y - points[i - 1][1])
      return length
    })
    let j = 0
    for (let i = 0; i < 8; i++) {
      const at = (length * i) / 7
      while (j < arc.length - 2 && arc[j + 1] < at) j++
      const u = (at - arc[j]) / (arc[j + 1] - arc[j] || 1)
      const a = points[j],
        c = points[j + 1] ?? a
      path.push(
        Math.round((255 * (a[0] + u * (c[0] - a[0]) - b.left)) / span),
        Math.round((255 * (a[1] + u * (c[1] - a[1]) - b.top)) / span),
      )
    }
  }
  return path
}
export function matchExample(ink: Stroke[], samples: Example[]) {
  if (!samples.length) return
  const path = signature(ink)
  if (!path) return
  const candidates = new Map<string, number>()
  for (const item of samples) {
    if (item.path.length !== path.length) continue
    let sum = 0
    for (let i = 0; i < path.length; i++) sum += (path[i] - item.path[i]) ** 2
    const error = Math.sqrt(sum / path.length) / 255
    if (error < 0.105) candidates.set(item.text, Math.min(candidates.get(item.text) ?? Infinity, error))
  }
  const [best, second] = [...candidates].sort((a, b) => a[1] - b[1])
  if (best && (!second || best[1] + 0.025 < second[1])) return best[0]
}
export function learn(ink: Stroke[], text: string) {
  const path = signature(ink)
  if (!path || !text || text.length > 32) return false
  try {
    const next = [
      { text, path },
      ...examples().filter((e) => !(e.path.length === path.length && e.path.every((p, i) => p === path[i]))),
    ]
    localStorage.setItem(key, JSON.stringify(next.slice(0, 180)))
    return true
  } catch {
    return false
  }
}
export function forget() {
  localStorage.removeItem(key)
}
