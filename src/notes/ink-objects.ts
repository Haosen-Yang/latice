import { bounds, alignPicked, type AlignMode } from './ink-edit'
import { layerOf } from './ink-layers'
import type { BoardView, Stroke } from './ink'

export function groupKey() {
  return crypto.getRandomValues(new Uint32Array(3)).join('-')
}
export function selectGroups(lines: Stroke[], picked: Stroke[]) {
  if (!picked.some((line) => line.group)) return picked
  const groups = new Set(picked.filter((s) => s.group).map((s) => layerOf(s) + '\0' + s.group))
  const selected = new Set(picked)
  return lines.filter(
    (s) => !s.locked && (selected.has(s) || (s.group && groups.has(layerOf(s) + '\0' + s.group))),
  )
}
export function independentCopies(items: Stroke[]) {
  const ids = new Map<string, string>()
  return items.map((s) => {
    if (!s.group) return s
    if (!ids.has(s.group)) ids.set(s.group, groupKey())
    return { ...s, group: ids.get(s.group) }
  })
}
export function objects(lines: Stroke[]) {
  const groups = new Map<string, Stroke[]>()
  const result: Stroke[][] = []
  for (const s of lines) {
    const key = s.group && layerOf(s) + '\0' + s.group
    const group = key ? groups.get(key) : undefined
    if (group) group.push(s)
    else {
      const entry = [s]
      if (key) groups.set(key, entry)
      result.push(entry)
    }
  }
  return result
}

// Align the outer boxes of objects. Never flatten a character or diagram
// into a stack of component strokes when a group is selected.
export function alignObjects(items: Stroke[], mode: AlignMode) {
  if (!items.some((s) => s.group)) return alignPicked(items, mode)
  const blocks = objects(items)
  const proxies = blocks.map((part): Stroke => {
    const b = bounds(part)
    return {
      ...part[0],
      points: [
        [b.left, b.top, 1],
        [b.right, b.bottom, 1],
      ],
    }
  })
  const next = alignPicked(proxies, mode)
  if (next === proxies) return items
  const changes = new Map<Stroke, Stroke>()
  for (let i = 0; i < next.length; i++) {
    const dx = next[i].points[0][0] - proxies[i].points[0][0]
    const dy = next[i].points[0][1] - proxies[i].points[0][1]
    for (const s of blocks[i])
      changes.set(s, { ...s, points: s.points.map(([x, y, p]) => [x + dx, y + dy, p]) })
  }
  return items.map((s) => changes.get(s)!)
}

export function cameraFor(view: Pick<BoardView, 'x' | 'y' | 'k'>, pixels: number, height: number) {
  const k = Math.min(8, Math.max(0.02, view.k)),
    u = (pixels * k) / 1000
  return { x: (500 - view.x) * u, y: (height / 2 - view.y) * u, k }
}
export function focusObject(items: Stroke[], pixels: number, tall: number) {
  const b = bounds(items)
  return {
    x: (b.left + b.right) / 2,
    y: (b.top + b.bottom) / 2,
    k: Math.min(2.4, 800 / Math.max(1, b.right - b.left, ((b.bottom - b.top) * pixels) / tall)),
  }
}
