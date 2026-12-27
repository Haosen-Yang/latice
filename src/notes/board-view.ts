import type { InkSheet, Stroke } from './ink'

export type Frame = { x: number; y: number; w: number; h: number }
type Camera = { x: number; y: number; k: number }
export function viewport({ x, y, k }: Camera, pixels: number, tall: number, pageHeight: number): Frame {
  const unit = 1000 / (pixels * k)
  return {
    x: 500 - (pixels / 2 + x) * unit,
    y: pageHeight / 2 - (tall / 2 + y) * unit,
    w: pixels * unit,
    h: tall * unit,
  }
}

const boundsCache = new WeakMap<Stroke, Frame>()
// Cache only committed, immutable strokes. A live stroke is painted separately.
export function extent(s: Stroke) {
  const hit = boundsCache.get(s)
  if (hit) return hit
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const [u, v] of s.points) {
    x = Math.min(x, u)
    y = Math.min(y, v)
    right = Math.max(right, u)
    bottom = Math.max(bottom, v)
  }
  const pad = s.width * 3 + 2
  const b = { x: x - pad, y: y - pad, w: right - x + 2 * pad, h: bottom - y + 2 * pad }
  boundsCache.set(s, b)
  return b
}
export function visible(s: Stroke, frame: Frame) {
  const box = extent(s)
  return (
    box.x <= frame.x + frame.w &&
    box.y <= frame.y + frame.h &&
    box.x + box.w >= frame.x &&
    box.y + box.h >= frame.y
  )
}

export function fitBoard(ink: Stroke[], sheet: InkSheet, height: number, aspect = 1000 / height): Frame {
  const photo = sheet.photo
  let x = photo?.x ?? Infinity,
    y = photo?.y ?? Infinity,
    right = photo ? photo.x + photo.w : -Infinity,
    bottom = photo ? photo.y + photo.h : -Infinity
  for (const s of ink) {
    const b = extent(s)
    x = Math.min(x, b.x)
    y = Math.min(y, b.y)
    right = Math.max(right, b.x + b.w)
    bottom = Math.max(bottom, b.y + b.h)
  }
  if (!Number.isFinite(x)) return { x: 0, y: 0, w: 1000, h: height }
  const w = Math.max(right - x, (bottom - y) * aspect, 1) * 1.1
  const h = w / aspect
  return { x: (right + x - w) / 2, y: (bottom + y - h) / 2, w, h }
}
export function overview(
  ink: Stroke[],
  sheet: InkSheet,
  height: number,
  pixels: number,
  tall: number,
): Camera {
  if (!pixels || !tall || (!ink.length && !sheet.photo)) return { x: 0, y: 0, k: 1 }
  const f = fitBoard(ink, sheet, height, pixels / tall)
  const k = Math.min(1, 1000 / f.w)
  return {
    k,
    x: ((500 - f.x - f.w / 2) * pixels * k) / 1000,
    y: ((height / 2 - f.y - f.h / 2) * pixels * k) / 1000,
  }
}

// Returning a board to paper is one reversible edit. Move the entire group,
// including any inserted photo, without clamping individual points to an edge.
export function toPaper(ink: Stroke[], sheet: InkSheet, height: number) {
  const photo = sheet.photo
  if (
    (!photo || (photo.x >= 0 && photo.y >= 0 && photo.x + photo.w <= 1000 && photo.y + photo.h <= height)) &&
    ink.every((line) => line.points.every(([x, y]) => x >= 0 && y >= 0 && x <= 1000 && y <= height))
  ) {
    return { ink, sheet: { ...sheet, board: undefined } }
  }
  const frame = fitBoard(ink, sheet, height)
  const k = Math.min(1, 1000 / frame.w)
  const dx = Math.min(Math.max(0, -frame.x * k), 1000 - (frame.x + frame.w) * k)
  const dy = Math.min(Math.max(0, -frame.y * k), height - (frame.y + frame.h) * k)
  const f = sheet.photo
  return {
    ink: ink.map((s): Stroke => ({
      ...s,
      width: Math.max(1, s.width * k),
      points: s.points.map(([x, y, p]) => [x * k + dx, y * k + dy, p]),
    })),
    sheet: {
      ...sheet,
      board: undefined,
      views: sheet.views?.map((view) => ({
        ...view,
        x: Math.max(-500000, Math.min(500000, view.x * k + dx)),
        y: Math.max(-500000, Math.min(500000, view.y * k + dy)),
        k: Math.min(8, view.k / k),
      })),
      photo: f && { ...f, x: f.x * k + dx, y: f.y * k + dy, w: f.w * k, h: f.h * k },
    },
  }
}

export function frameTransform(ctx: CanvasRenderingContext2D, frame: Frame) {
  const u = ctx.canvas.width / frame.w,
    v = ctx.canvas.height / frame.h
  ctx.setTransform(u, 0, 0, v, -frame.x * u, -frame.y * v)
}
