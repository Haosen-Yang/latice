export type PdfMode = 'single' | 'columns' | 'spread' | 'pair' | 'continuous' | 'reflow'
export type PdfLayout = { mode: PdfMode; crop: boolean }
export const pageBox = { x: 0, y: 0, width: 1, height: 1 }
export function sliderRail(value: number, min = 5, max = 100) {
  const end = ((value - min) * 100) / (max - min)
  return {
    '--rail': 'linear-gradient(to right, var(--action, #1865cb) ' + end + '%, #87878c48 ' + end + '%)',
  } as React.CSSProperties
}
export type Box = typeof pageBox
export function readLayout(key?: string): PdfLayout {
  const value = key && localStorage.getItem(key)
  const mode = value?.split('+')[0]
  return {
    mode:
      mode === 'spread' || mode === 'columns' || mode === 'continuous' || mode === 'reflow' || mode === 'pair'
        ? mode
        : 'single',
    crop: !!value?.endsWith('+crop'),
  }
}

// Only trim a near-white border. Scans with dark edges or very sparse title
// pages keep their dimensions. Never trim more than 18% on a single side.
export function margins(bytes: Uint8ClampedArray, w: number, h: number): Box {
  const across = new Uint16Array(w)
  const down = new Uint16Array(h)
  let pixels = 0
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      if (bytes[i + 3] < 64 || (bytes[i] > 244 && bytes[i + 1] > 244 && bytes[i + 2] > 244)) continue
      pixels++
      across[x]++
      down[y]++
    }
  }
  if (pixels < 0.002 * w * h) return pageBox
  // A lone speck on the scanner glass shouldn't make an entire margin visible.
  // Keep thin lines and marginal marks, including one-pixel-wide rules.
  const edge = (axis: Uint16Array, step: number) => {
    let i = step > 0 ? 0 : axis.length - 1
    while (i >= 0 && i < axis.length && axis[i] < 2 && (!axis[i] || !axis[i + step])) i += step
    return i
  }
  const l = edge(across, 1),
    r = edge(across, -1)
  const t = edge(down, 1),
    b = edge(down, -1)
  if (r - l < 0.32 * w || b - t < 0.26 * h) return pageBox
  const trim = (distance: number, extent: number) => Math.max(0, Math.min(0.18, distance / extent - 0.027))
  const x = trim(l, w),
    y = trim(t, h)
  return {
    x,
    y,
    width: 1 - x - trim(w - r - 1, w),
    height: 1 - y - trim(h - b - 1, h),
  }
}
// A gutter should be a sustained dip in the ink projection, bordered by
// actual text on both sides. Ignore running heads, page numbers and rules.
export function gutter(bytes: Uint8ClampedArray, w: number, h: number, box: Box) {
  const x0 = Math.floor(box.x * w)
  const span = Math.floor(box.width * w)
  const top = Math.floor((box.y + box.height * 0.12) * h)
  const end = Math.floor((box.y + box.height * 0.88) * h)
  if (span < 64 || end - top < 32) return 0.5
  const ink = new Uint16Array(span)
  let total = 0
  for (let y = top; y < end; y++) {
    for (let x = 0, i = (y * w + x0) * 4; x < span; x++, i += 4) {
      if (bytes[i + 3] >= 64 && Math.min(bytes[i], bytes[i + 1], bytes[i + 2]) < 208) {
        ink[x]++
        total++
      }
    }
  }
  const average = total / span
  if (average < (end - top) * 0.012) return 0.5
  const flank = Math.round(span * 0.08)
  let best = 0
  let split = 0.5
  for (let x = Math.floor(span * 0.3); x < span * 0.7; x++) {
    if (ink[x] > average * 0.32) continue
    const start = x
    while (x < span * 0.7 && ink[x] <= average * 0.32) x++
    const width = x - start
    const midpoint = (start + x) / (2 * span)
    if (width < span * 0.012 || width > span * 0.15 || Math.abs(midpoint - 0.5) > 0.13) continue
    let left = 0,
      right = 0
    for (let d = 0; d < flank; d++) {
      left += ink[start - d - 1]
      right += ink[x + d]
    }
    if (Math.min(left, right) < flank * average * 0.38) continue
    const score = width / (1 + 5 * Math.abs(0.5 - midpoint))
    if (score > best) {
      best = score
      split = midpoint
    }
  }
  return split
}
export function analysePage(canvas: HTMLCanvasElement | HTMLImageElement, crop: boolean, columns: boolean) {
  if (!crop && !columns) return { box: pageBox, split: 0.5 }
  const mini = document.createElement('canvas')
  const width = canvas instanceof HTMLImageElement ? canvas.naturalWidth : canvas.width
  const height = canvas instanceof HTMLImageElement ? canvas.naturalHeight : canvas.height
  const k = Math.min(1, 400 / Math.max(width, height))
  const w = (mini.width = Math.max(1, Math.round(width * k)))
  const h = (mini.height = Math.max(1, Math.round(height * k)))
  const ctx = mini.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { box: pageBox, split: 0.5 }
  ctx.drawImage(canvas, 0, 0, w, h)
  const bytes = ctx.getImageData(0, 0, w, h).data
  mini.width = mini.height = 0
  const box = crop ? margins(bytes, w, h) : pageBox
  return { box, split: columns ? gutter(bytes, w, h, box) : 0.5 }
}
// Strength affects only the estimated blank margins, never the detected ink.
export function trimStrength(base: Box, percent: number) {
  const fraction = Math.min(100, Math.max(0, percent)) / 100
  if (!fraction || base === pageBox) return pageBox
  return {
    x: base.x * fraction,
    y: base.y * fraction,
    width: 1 - (1 - base.width) * fraction,
    height: 1 - (1 - base.height) * fraction,
  }
}
export function columnBox(base: Box, side: 'left' | 'right' | undefined, split = 0.5) {
  if (!side) return base
  const start = side === 'right' ? split - 0.04 : 0
  const end = side === 'left' ? split + 0.04 : 1
  return {
    ...base,
    x: base.x + start * base.width,
    width: (end - start) * base.width,
  }
}
