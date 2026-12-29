import { extent, fitBoard, visible, frameTransform, type Frame } from './board-view'
import { drawPaper, portraitHeight, type PaperGuide } from './paper'
export type SheetPhoto = { src: string; x: number; y: number; w: number; h: number }
export type BoardView = { name: string; x: number; y: number; k: number }
export type InkSheet = {
  transcript?: string
  views?: BoardView[]
  paper: number
  tint: number
  portrait: boolean
  photo?: SheetPhoto
  board?: boolean
  guide?: PaperGuide
}
const sheetImages = new WeakMap<SheetPhoto, HTMLImageElement>()
const pendingDraw = new WeakMap<HTMLCanvasElement, SheetPhoto>()
export async function prepareSheet(sheet?: InkSheet) {
  const photo = sheet?.photo
  if (!photo) return
  let img = sheetImages.get(photo)
  if (!img) {
    if (!/^data:image\/(png|jpeg);base64,/.test(photo.src)) throw Error('无效的手写页图片')
    img = new Image()
    img.src = photo.src
    sheetImages.set(photo, img)
  }
  if (!img.complete || !img.naturalWidth) await img.decode()
}
export type Point = [number, number, number]
export type Stroke = {
  margin?: { offset: number; quote: string; dx: number; dy: number; end?: number; span?: string }
  group?: string
  layer?: string
  locked?: boolean
  brush?: 'pencil' | 'ball'
  text?: string
  textLines?: string[]
  sheet?: number
  portrait?: boolean
  paper?: number
  tint?: number
  color: string
  width: number
  points: Point[]
  marker: boolean
}
export const width = 1000,
  height = 600
export const maxSheets = 1000
export const sheetHeight = (ink: Stroke[], page?: InkSheet) =>
  (ink[0]?.portrait ?? page?.portrait) ? portraitHeight : height
// Keep geometry for immutable pressure strokes. The live stroke is painted
// incrementally with paint(), never cached while the pen is down.
const outlines = new WeakMap<Stroke, Path2D>()
function pressurePath(stroke: Stroke) {
  const cached = outlines.get(stroke)
  if (cached) return cached
  const path = new Path2D()
  const pts = stroke.points,
    radius = stroke.width / 2
  const sides: number[] = []
  let dx = 0,
    dy = 0
  let start = 0
  // Split at reversals to retain a round cusp instead of folding the contour.
  for (let i = 0; i < pts.length; i++) {
    const [x, y, p] = pts[i],
      last = pts[i - 1],
      next = pts[i + 1]
    const u = next ? next[0] - x : dx,
      v = next ? next[1] - y : dy
    const mag = Math.hypot(u, v) || 1
    const nx = u / mag,
      ny = v / mag
    const reverse = last && next && dx * nx + dy * ny < -0.12
    const r = radius * p
    const ax = last ? dx : nx,
      ay = last ? dy : ny
    const tx = reverse ? ax : ax + nx,
      ty = reverse ? ay : ay + ny
    const k = r / (Math.hypot(tx, ty) || 1)
    const sx = ty * k,
      sy = -tx * k
    if (i === start) path.moveTo(x + sx, y + sy)
    else path.lineTo(x + sx, y + sy)
    sides.push(x - sx, y - sy)
    if (!next || reverse) {
      const end = Math.atan2(ay, ax)
      path.arc(x, y, r, end - Math.PI / 2, end + Math.PI / 2)
      for (let j = sides.length - 4; j >= 0; j -= 2) path.lineTo(sides[j], sides[j + 1])
      const a = pts[start],
        b = pts[start + 1]
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
      path.arc(a[0], a[1], a[2] * radius, angle + Math.PI / 2, angle + 1.5 * Math.PI)
      path.closePath()
      sides.length = 0
      if (reverse) {
        start = i
        path.moveTo(x + ny * r, y - nx * r)
        sides.push(x - ny * r, y + nx * r)
      }
    }
    dx = nx
    dy = ny
  }
  outlines.set(stroke, path)
  return path
}
export function paintFixed(ctx: CanvasRenderingContext2D, s: Stroke) {
  if (!s.marker && !s.text && !s.brush && s.points.length > 2 && typeof Path2D === 'function') {
    ctx.fillStyle = s.color
    ctx.fill(pressurePath(s))
  } else paint(ctx, s)
}
export function paint(ctx: CanvasRenderingContext2D, stroke: Stroke, from = 0) {
  const { points, color, marker } = stroke
  if (!points.length) return
  ctx.strokeStyle = ctx.fillStyle = color
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (stroke.text && stroke.textLines?.length && points.length === 2) {
    const [[x, y], [right, bottom]] = points
    const line = (bottom - y) / stroke.textLines.length
    if (line <= 0 || right <= x) return
    ctx.save()
    ctx.font =
      line / 1.35 + 'px system-ui, "Noto Sans SC", "Latice Han Sans", "Latice Han Extended", sans-serif'
    ctx.textBaseline = 'middle'
    stroke.textLines.forEach((s, i) => ctx.fillText(s, x, y + line * (i + 0.5), right - x))
    ctx.restore()
    return
  }
  if (marker || stroke.brush === 'ball') {
    ctx.globalAlpha = marker ? 0.32 : 1
    ctx.lineCap = marker ? 'square' : 'round'
    ctx.lineWidth = stroke.width * (marker ? 4 : 1)
    ctx.beginPath()
    const at = Math.max(0, from - 1)
    ctx.moveTo(points[at][0], points[at][1])
    if (points.length === 1) ctx.lineTo(points[0][0] + 0.01, points[0][1])
    else for (let i = at + 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1])
    ctx.stroke()
    ctx.globalAlpha = 1
    return
  }
  const pencil = stroke.brush === 'pencil'
  if (pencil) ctx.globalAlpha = 0.48
  if (from === 0) {
    ctx.beginPath()
    ctx.arc(points[0][0], points[0][1], (stroke.width * points[0][2]) / 2, 0, 2 * Math.PI)
    ctx.fill()
  }
  for (let i = Math.max(1, from); i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    ctx.lineWidth = (stroke.width * (a[2] + b[2])) / 2
    if (pencil) {
      // Three fine dry lines follow the same pressure curve. Keep grain
      // deterministic so every preview, save and export looks identical.
      const radius = ctx.lineWidth * 0.44
      const distance = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const nx = (b[1] - a[1]) / distance,
        ny = (a[0] - b[0]) / distance
      ctx.lineWidth = Math.max(0.65, radius * 0.65)
      ctx.globalAlpha = Math.min(0.83, 0.25 + 0.28 * b[2])
      ctx.beginPath()
      for (const k of [-1, 0, 1]) {
        const gap = k * radius * (i % 3 === 0 ? 0.84 : 1)
        ctx.moveTo(a[0] + nx * gap, a[1] + ny * gap)
        ctx.lineTo(b[0] + nx * gap, b[1] + ny * gap)
      }
      ctx.stroke()
      continue
    }
    // Join the two pressure-sized ends with a tapered strip. Fast samples
    // have visibly different widths, so a constant-width segment forms bumps.
    if (Math.abs(a[2] - b[2]) * stroke.width > 0.35) {
      const radius = stroke.width / 2,
        r0 = a[2] * radius,
        r1 = b[2] * radius
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const nx = (b[1] - a[1]) / length,
        ny = (a[0] - b[0]) / length
      ctx.beginPath()
      ctx.moveTo(a[0] + nx * r0, a[1] + ny * r0)
      ctx.lineTo(b[0] + nx * r1, b[1] + ny * r1)
      ctx.lineTo(b[0] - nx * r1, b[1] - ny * r1)
      ctx.lineTo(a[0] - nx * r0, a[1] - ny * r0)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.arc(b[0], b[1], r1, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(b[0], b[1])
      ctx.stroke()
    }
  }
  if (pencil) ctx.globalAlpha = 1
}
// Reuse a small repeating pattern across panning, undo snapshots and
// thumbnails. Plain grids repeat one cell instead of the edge of a page.
const tiles = new Map<string, HTMLCanvasElement>()
export function drawBoard(ctx: CanvasRenderingContext2D, sheet: InkSheet, height: number, frame: Frame) {
  const { paper, tint, guide } = sheet
  const size = paper === 0 ? 1 : paper <= 5 ? (guide?.spacing ?? [1, 60, 50, 50, 90, 32][paper]) : 0
  const key = JSON.stringify([paper, tint, guide, height])
  let tile = tiles.get(key)
  if (!tile) {
    tile = document.createElement('canvas')
    tile.width = size || width
    tile.height = size || height
    const brush = tile.getContext('2d')!
    if (size && paper !== 3) brush.translate(-size / 2, -size / 2)
    drawPaper(brush, paper, tint, size ? size * 2 : height, guide)
    if (tiles.size >= 6) tiles.delete(tiles.keys().next().value!)
    tiles.set(key, tile)
  }
  const pattern = ctx.createPattern(tile, 'repeat')!
  if (size && paper !== 3) pattern.setTransform(new DOMMatrix().translate(-size / 2, -size / 2))
  ctx.fillStyle = pattern
  ctx.fillRect(frame.x, frame.y, frame.w, frame.h)
}
export function render(
  canvas: HTMLCanvasElement,
  ink: Stroke[],
  paper = false,
  logicalHeight = sheetHeight(ink),
  page?: InkSheet,
  camera?: Frame,
) {
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / logicalHeight, 0, 0)
  ctx.clearRect(0, 0, width, logicalHeight)
  const frame = camera ?? (page?.board ? fitBoard(ink, page, logicalHeight) : undefined)
  if (frame) frameTransform(ctx, frame)
  if (paper && page?.board && frame) drawBoard(ctx, page, logicalHeight, frame)
  else if (paper)
    drawPaper(
      ctx,
      ink[0]?.paper ?? page?.paper ?? 0,
      ink[0]?.tint ?? page?.tint ?? 0,
      logicalHeight,
      page?.guide,
    )
  pendingDraw.delete(canvas)
  if (paper && page?.photo) {
    const f = page.photo
    const img = sheetImages.get(f)
    if (img?.complete && img.naturalWidth) ctx.drawImage(img, f.x, f.y, f.w, f.h)
    else {
      // Exports await prepareSheet before rasterisation. Lazy thumbnails can
      // finish decoding later, provided this canvas still shows the same page.
      pendingDraw.set(canvas, f)
      void prepareSheet(page)
        .then(() => {
          if (canvas.isConnected && canvas.width > 1 && pendingDraw.get(canvas) === f)
            render(canvas, ink, paper, logicalHeight, page, camera)
        })
        .catch(() => pendingDraw.delete(canvas))
    }
  }
  for (const stroke of ink) if (!frame || visible(stroke, frame)) paintFixed(ctx, stroke)
}
// Repaint only the dirty rectangle after finishing a nib. A full repaint
// incurring thousands of unrelated strokes would interrupt the next pen-down.
export function refreshStroke(
  canvas: HTMLCanvasElement,
  lines: Stroke[] | ((area: Frame) => Stroke[]),
  logicalHeight: number,
  frame: Frame | undefined,
  ink: Stroke,
) {
  repaintArea(canvas, lines, logicalHeight, frame, extent(ink))
}

export function repaintArea(
  canvas: HTMLCanvasElement,
  lines: Stroke[] | ((area: Frame) => Stroke[]),
  logicalHeight: number,
  frame: Frame | undefined,
  box: Frame,
) {
  const ctx = canvas.getContext('2d')!
  const camera = frame || { x: 0, y: 0, w: width, h: logicalHeight }
  const margin = (4 * camera.w) / canvas.width
  const { x, y } = box
  const right = x + box.w,
    bottom = y + box.h
  // Clip to whole device pixels so antialiasing won't fade neighboring ink.
  const sx = canvas.width / camera.w,
    sy = canvas.height / camera.h
  const x0 = Math.floor((x - margin - camera.x) * sx),
    y0 = Math.floor((y - margin - camera.y) * sy)
  const w = Math.ceil((right + margin - camera.x) * sx) - x0,
    h = Math.ceil((bottom + margin - camera.y) * sy) - y0
  const dirty = { x: camera.x + x0 / sx, y: camera.y + y0 / sy, w: w / sx, h: h / sy }
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath()
  ctx.rect(x0, y0, w, h)
  ctx.clip()
  ctx.clearRect(x0, y0, w, h)
  frameTransform(ctx, camera)
  for (const line of typeof lines === 'function' ? lines(dirty) : lines)
    if (visible(line, dirty)) paintFixed(ctx, line)
  ctx.restore()
}
export function picture(ink: Stroke[], page?: InkSheet) {
  const canvas = document.createElement('canvas')
  canvas.width = width * 1.6
  canvas.height = sheetHeight(ink, page) * 1.6
  render(canvas, ink, true, sheetHeight(ink, page), page)
  return canvas.toDataURL('image/png')
}

function nearSegment(p: Point, a: Point, b: Point, radius2: number) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  const x = p[0] - a[0],
    y = p[1] - a[1]
  const t = Math.min(1, Math.max(0, (x * dx + y * dy) / (dx * dx + dy * dy || 1)))
  return (x - t * dx) ** 2 + (y - t * dy) ** 2 <= radius2
}

function side(a: Point, b: Point, p: Point) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
}

// A fast eraser can cross a thin line between two pointer samples. Test the
// entire sweep. For disjoint segments the closest pair includes an endpoint.
export function touches(stroke: Stroke, to: Point, from = to, size = 12) {
  const radius = size + stroke.width * (stroke.marker ? 2 : 0.6)
  const r2 = radius * radius
  const left = Math.min(from[0], to[0]) - radius,
    right = Math.max(from[0], to[0]) + radius
  const top = Math.min(from[1], to[1]) - radius,
    bottom = Math.max(from[1], to[1]) + radius
  const points = stroke.points
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[i + 1] ?? a
    if (
      (a[0] < left && b[0] < left) ||
      (a[0] > right && b[0] > right) ||
      (a[1] < top && b[1] < top) ||
      (a[1] > bottom && b[1] > bottom)
    )
      continue
    if (nearSegment(to, a, b, r2)) return true
    if (from === to) continue
    if (
      nearSegment(from, a, b, r2) ||
      nearSegment(a, from, to, r2) ||
      (side(a, b, from) * side(a, b, to) < 0 && side(from, to, a) * side(from, to, b) < 0)
    )
      return true
  }
  return false
}
