import { fitBoard, type Frame } from './board-view'
import { bounds } from './ink-edit'
import { width, type InkSheet, type Stroke } from './ink'

export type InkArea = 'page' | 'screen' | 'selection'

export function inkFrame(area: InkArea, lines: Stroke[], sheet: InkSheet, height: number, screen: Frame) {
  if (area === 'screen') return screen
  if (area === 'selection' && lines.length) {
    const box = bounds(lines)
    const pad = lines.reduce((v, s) => Math.max(v, s.width * (s.marker ? 3 : 1.2) + 8), 14)
    return {
      x: box.left - pad,
      y: box.top - pad,
      w: box.right - box.left + 2 * pad,
      h: box.bottom - box.top + 2 * pad,
    }
  }
  return sheet.board ? fitBoard(lines, sheet, height) : { x: 0, y: 0, w: width, h: height }
}

export function cropToWindow(
  paper: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>,
  stage: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  height: number,
): Frame {
  const l = Math.max(paper.left, stage.left),
    t = Math.max(paper.top, stage.top)
  const r = Math.min(paper.right, stage.right),
    b = Math.min(paper.bottom, stage.bottom)
  if (l >= r || t >= b) return { x: 0, y: 0, w: width, h: height }
  return {
    x: (width * (l - paper.left)) / paper.width,
    y: (height * (t - paper.top)) / paper.height,
    w: (width * (r - l)) / paper.width,
    h: (height * (b - t)) / paper.height,
  }
}

// Keep the same scale on each axis. Avoid oversized canvas allocations on
// phones even when an infinite board has very widely separated objects.
export function cropPixels(frame: Frame, longEdge: number) {
  const ratio = Math.min(10, longEdge / Math.max(frame.w, frame.h))
  return { width: Math.max(1, Math.round(ratio * frame.w)), height: Math.max(1, Math.round(ratio * frame.h)) }
}
