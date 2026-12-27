import { sheetHeight, width, type InkSheet } from './ink'
import { limit } from './ink-edit'

function half(sheet: InkSheet, span: number) {
  return (sheetHeight([], sheet) * span) / (2 * width)
}

// Offsets are relative to the active sheet's centre. Rebase instead of
// maintaining an ever taller canvas, including in mixed-orientation notes.
export function rollPosition(sheets: InkSheet[], page: number, y: number, span: number, stageHeight: number) {
  if (span <= 0) return { page, y: 0, shift: 0 }
  let shift = 0
  let h = half(sheets[page], span)
  while (page + 1 < sheets.length && y < -h) {
    const next = half(sheets[++page], span)
    y += h + next
    shift += h + next
    h = next
  }
  while (page > 0 && y > h) {
    const prev = half(sheets[--page], span)
    y -= h + prev
    shift -= h + prev
    h = prev
  }
  const edge = Math.max(0, h - stageHeight / 2)
  return { page, shift, y: limit(y, page === sheets.length - 1 ? -edge : -h, page === 0 ? edge : h) }
}

export function nearby(sheets: InkSheet[], page: number, y: number, span: number, stageHeight: number) {
  const tiles: { page: number; offset: number; height: number }[] = []
  if (span <= 0) return tiles
  for (const direction of [-1, 1]) {
    let edge = direction * y + half(sheets[page], span)
    for (
      let i = page + direction;
      sheets[i] && edge < stageHeight / 2 && Math.abs(i - page) <= 5;
      i += direction
    ) {
      const h = half(sheets[i], span)
      tiles.push({ page: i, offset: direction * (edge + h) - y, height: h * 2 })
      edge += h * 2
    }
  }
  return tiles
}
