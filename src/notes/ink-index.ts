import { extent, visible, type Frame } from './board-view'
import { eraseAt } from './ink-edit'
import type { Point, Stroke } from './ink'

// Sparse board in page coordinates. Wide marks are kept separately to avoid
// allocating thousands of cells when the writer draws across an entire map.
const pitch = 100
function cells(box: Frame, visit: (key: string) => void, limit: number) {
  const left = Math.floor(box.x / pitch),
    top = Math.floor(box.y / pitch)
  const right = Math.floor((box.x + box.w) / pitch),
    bottom = Math.floor((box.y + box.h) / pitch)
  if (
    ![left, right, top, bottom].every(Number.isSafeInteger) ||
    (right - left + 1) * (bottom - top + 1) > limit
  )
    return false
  for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) visit(x + ',' + y)
  return true
}
export class InkIndex {
  private bins = new Map<string, number[]>()
  private wide: number[] = []
  private lines: Stroke[] = []
  // An ordinary pen-up appends one immutable stroke. Rebuild on undo,
  // reorder, erase or a new page, never while the pen is moving.
  sync(lines: Stroke[]) {
    if (lines === this.lines) return this
    let start = this.lines.length
    if (lines.length < start || this.lines.some((s, i) => lines[i] !== s)) {
      this.bins.clear()
      this.wide = []
      start = 0
    }
    for (let i = start; i < lines.length; i++) {
      const box = extent(lines[i])
      if (
        !cells(
          box,
          (key) => {
            const bin = this.bins.get(key)
            if (bin) bin.push(i)
            else this.bins.set(key, [i])
          },
          48,
        )
      )
        this.wide.push(i)
    }
    this.lines = lines
    return this
  }
  query(frame: Frame): Stroke[] {
    const positions = new Set(this.wide)
    if (
      this.lines.length < 96 ||
      !cells(
        frame,
        (key) => {
          const bin = this.bins.get(key)
          if (bin) for (const i of bin) positions.add(i)
        },
        900,
      ) ||
      positions.size > this.lines.length * 0.42
    )
      return this.lines.filter((s) => visible(s, frame))
    return [...positions]
      .sort((a, b) => a - b)
      .map((i) => this.lines[i])
      .filter((s) => visible(s, frame))
  }
}

export function union(a: Frame | undefined, b: Frame) {
  if (!a) return b
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

export class EraserPass {
  private edits = new Map<Stroke, Stroke[]>()
  dirty?: Frame
  private grid: InkIndex
  private whole: boolean
  private layer?: string
  constructor(grid: InkIndex, whole: boolean, layer?: string) {
    this.grid = grid
    this.whole = whole
    this.layer = layer
  }
  move(a: Point, b: Point, r: number) {
    const box = {
      x: Math.min(a[0], b[0]) - r,
      y: Math.min(a[1], b[1]) - r,
      w: Math.abs(a[0] - b[0]) + 2 * r,
      h: Math.abs(a[1] - b[1]) + 2 * r,
    }
    const candidates = this.grid.query(box).filter((s) => !s.locked && !s.text)
    if (!candidates.length) return
    const n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / r))
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const at: Point = [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, 1]
      for (const line of candidates) {
        const parts = this.edits.get(line) ?? [line]
        if (!parts.length) continue
        const next = eraseAt(parts, at, r, this.whole, this.layer)
        if (next === parts) continue
        this.edits.set(line, next)
        this.dirty = union(this.dirty, extent(line))
      }
    }
  }
  apply(lines: Stroke[]) {
    if (!this.edits.size) return lines
    const result: Stroke[] = []
    for (const line of lines) {
      const parts = this.edits.get(line)
      if (parts) for (const part of parts) result.push(part)
      else result.push(line)
    }
    return result
  }
}
