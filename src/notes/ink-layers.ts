import type { Stroke } from './ink'

export const baseLayer = '原稿'
export const layerOf = (s: Stroke) => s.layer ?? baseLayer
export const validLayer = (v: unknown) =>
  typeof v === 'string' && v.length > 0 && v.length <= 24 && v === v.trim() && !/[\u0000-\u001f]/.test(v)

export function layerRows(lines: Stroke[], active: string) {
  const rows = new Map<string, { name: string; count: number; locked: boolean }>()
  const row = (name: string) => {
    let item = rows.get(name)
    if (!item) {
      item = { name, count: 0, locked: false }
      rows.set(name, item)
    }
    return item
  }
  for (const s of lines) {
    const item = row(layerOf(s))
    item.count++
    if (s.locked) item.locked = true
  }
  row(active)
  return Array.from(rows.values()).reverse()
}
export function lockLayer(lines: Stroke[], name: string, lock: boolean) {
  return lines.map((s) => (layerOf(s) === name ? { ...s, locked: lock || undefined } : s))
}
// Maintain order within the layer. Render/export code uses the same flat list,
// so older readers can still display every object even without layer controls.
export function addToLayer(lines: Stroke[], name: string, items: Stroke[], back = false) {
  if (lines.some((s) => layerOf(s) === name && s.locked)) return lines
  const index = back
    ? lines.findIndex((s) => layerOf(s) === name)
    : lines.findLastIndex((s) => layerOf(s) === name)
  const at = index < 0 ? lines.length : index + (back ? 0 : 1)
  return [...lines.slice(0, at), ...items, ...lines.slice(at)]
}
export function moveToLayer(lines: Stroke[], items: Stroke[], name: string) {
  if (items.some((s) => s.locked) || lines.some((s) => layerOf(s) === name && s.locked)) return lines
  const picked = new Set(items)
  return addToLayer(
    lines.filter((s) => !picked.has(s)),
    name,
    items.map((s) => ({ ...s, layer: name })),
  )
}
