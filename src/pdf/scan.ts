type Rect = { left: number; top: number; width: number; height: number }
// For a manually requested multi-column pass, find a sustained gutter near
// each division. Keep spanning headings and footers in a separate row.
export function scanRegions(data: Uint8ClampedArray, w: number, h: number, count: 2 | 3) {
  const down = new Uint16Array(w),
    across = new Uint16Array(h)
  const dark = (x: number, y: number) => {
    const p = (y * w + x) * 4
    return data[p + 3] > 80 && data[p] + data[p + 1] + data[p + 2] < 640
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (dark(x, y)) {
        across[y]++
        if (y > h * 0.17 && y < h * 0.83) down[x]++
      }
    }
  const edges = [0]
  for (let i = 1; i < count; i++) {
    const mid = Math.round((w * i) / count)
    const radius = Math.floor((0.22 * w) / count),
      span = Math.max(1, Math.round(w * 0.006))
    let best = Infinity,
      where = mid
    for (let x = mid - radius; x <= mid + radius; x++) {
      let ink = 0
      for (let j = x - span; j <= x + span; j++) ink += down[j]
      const score = ink + Math.abs(x - mid) * 0.08
      if (score < best) {
        best = score
        where = x
      }
    }
    let a = where,
      b = where
    while (a > mid - radius && down[a - 1] === 0) a--
    while (b < mid + radius && down[b + 1] === 0) b++
    edges.push(Math.round((a + b) / 2))
  }
  const boundary = (reverse: boolean) => {
    const row = (k: number) => (reverse ? h - 1 - k : k)
    let crossed = false,
      space = 0
    for (let k = 0; k < 0.2 * h; k++) {
      const y = row(k)
      if (edges.slice(1).some((x) => dark(x, y) || dark(x - 1, y))) {
        crossed = true
        space = 0
      }
      if (crossed) {
        space = across[y] < 2 ? space + 1 : 0
        if (space >= Math.max(3, h * 0.009)) return row(k - Math.floor(space / 2))
      }
    }
    return reverse ? h : 0
  }
  const top = boundary(false),
    bottom = boundary(true)
  edges.push(w)
  const regions: Rect[] = []
  if (top) regions.push({ left: 0, top: 0, width: w, height: top })
  for (let i = 0; i < count; i++)
    regions.push({ left: edges[i], top, width: edges[i + 1] - edges[i], height: bottom - top })
  if (bottom < h) regions.push({ left: 0, top: bottom, width: w, height: h - bottom })
  return regions
}

// Avoid running the entire large scan through the OCR bridge for each
// column. A small white border keeps glyphs away from the recognition edge.
export function cropRegion(canvas: HTMLCanvasElement, rect: Rect) {
  const cropped = document.createElement('canvas')
  const { top, left, width, height } = rect
  const margin = 22
  cropped.width = width + 2 * margin
  cropped.height = height + 2 * margin
  const ctx = cropped.getContext('2d', { alpha: false })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, cropped.width, cropped.height)
  ctx.drawImage(canvas, left, top, width, height, margin, margin, width, height)
  return cropped
}
export function pageRegions(canvas: HTMLCanvasElement, count: number): Rect[] {
  const { width, height } = canvas
  if ((count !== 2 && count !== 3) || width < 180 || height < 160) return [{ left: 0, top: 0, width, height }]
  const tiny = document.createElement('canvas')
  const scale = Math.min(1, 640 / Math.max(width, height))
  const w = (tiny.width = Math.round(width * scale))
  const h = (tiny.height = Math.round(height * scale))
  const ctx = tiny.getContext('2d', { alpha: false })!
  ctx.drawImage(canvas, 0, 0, w, h)
  const regions = scanRegions(ctx.getImageData(0, 0, w, h).data, w, h, count)
  tiny.width = tiny.height = 0
  const x = (n: number) => Math.round((n * width) / w)
  const y = (n: number) => Math.round((n * height) / h)
  return regions.map((r) => ({
    left: x(r.left),
    top: y(r.top),
    width: x(r.left + r.width) - x(r.left),
    height: y(r.top + r.height) - y(r.top),
  }))
}
