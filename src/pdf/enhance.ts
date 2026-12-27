// PDF recognition operates on a temporary raster only. The document, text
// coordinates and existing pen strokes always stay in the original space.
function luminance(bytes: Uint8ClampedArray, i: number) {
  return (bytes[i] * 77 + bytes[i + 1] * 150 + bytes[i + 2] * 29) >> 8
}

export function scanTones(bytes: Uint8ClampedArray) {
  const values = new Uint32Array(256)
  for (let i = 0; i < bytes.length; i += 4) values[luminance(bytes, i)]++
  const quantile = (p: number) => {
    let sum = 0
    for (let v = 0; v < 256; v++) {
      sum += values[v]
      if (sum > (bytes.length / 4) * p) return v
    }
    return 255
  }
  const dark = quantile(0.01),
    light = quantile(0.92)
  if (light - dark < 14) return { dark: 0, light: 255 }
  return { dark, light }
}

export function scanTilt(bytes: Uint8ClampedArray, w: number, h: number) {
  const { dark, light } = scanTones(bytes)
  const ink: number[] = []
  // Ignore scanner frames. Estimate which shear aligns repeated baselines.
  for (let y = Math.floor(h * 0.07); y < h * 0.93; y++)
    for (let x = Math.floor(w * 0.07); x < w * 0.93; x++)
      if (luminance(bytes, 4 * (y * w + x)) < light * 0.58 + dark * 0.42) ink.push(x, y)
  if (ink.length < 500 || ink.length > w * h * 0.55) return 0
  const border = Math.ceil(w * 0.14)
  const rows = new Uint32Array(h + border * 2 + 2)
  const score = (angle: number) => {
    const slope = Math.tan((angle * Math.PI) / 180)
    rows.fill(0)
    for (let i = 0; i < ink.length; i += 2) rows[Math.round(ink[i + 1] + border + slope * ink[i])]++
    let score = 0
    for (let j = 1; j < rows.length; j++) score += (rows[j] - rows[j - 1]) ** 2
    return score
  }
  const baseline = score(0)
  let best = baseline,
    tilt = 0
  for (let n = -24; n <= 24; n++) {
    const value = score(n / 4)
    if (value > best) {
      best = value
      tilt = n / 4
    }
  }
  return best > baseline * 1.45 && Math.abs(tilt) < 6 ? tilt : 0
}

function rotate(canvas: HTMLCanvasElement, degrees: number) {
  if (!degrees) return
  const src = document.createElement('canvas')
  const w = (src.width = canvas.width)
  const h = (src.height = canvas.height)
  src.getContext('2d', { alpha: false })!.drawImage(canvas, 0, 0)
  const angle = (degrees * Math.PI) / 180
  const cos = Math.abs(Math.cos(angle)),
    sin = Math.abs(Math.sin(angle))
  canvas.width = Math.ceil(w * cos + h * sin - 1e-7)
  canvas.height = Math.ceil(w * sin + h * cos - 1e-7)
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.save()
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(angle)
  ctx.drawImage(src, -w / 2, -h / 2)
  ctx.restore()
  src.width = src.height = 0
}

export function adjustScan(canvas: HTMLCanvasElement, angle: number, enhance: boolean) {
  rotate(canvas, angle)
  if (!enhance) return 0
  const small = document.createElement('canvas')
  const scale = Math.min(1, 540 / Math.max(canvas.width, canvas.height))
  const w = (small.width = Math.max(1, Math.round(canvas.width * scale)))
  const h = (small.height = Math.max(1, Math.round(canvas.height * scale)))
  const ctx = small.getContext('2d', { willReadFrequently: true, alpha: false })!
  ctx.drawImage(canvas, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)
  const tilt = scanTilt(data, w, h)
  const { dark, light } = scanTones(data)
  small.width = small.height = 0
  rotate(canvas, tilt)
  // Apply the contrast curve in strips to avoid allocating a second full
  // image buffer while the recognizer is also resident on a small phone.
  const root = canvas.getContext('2d')!
  const factor = 255 / (light - dark)
  for (let y = 0; y < canvas.height; y += 192) {
    const pixels = root.getImageData(0, y, canvas.width, Math.min(192, canvas.height - y))
    const b = pixels.data
    for (let i = 0; i < b.length; i += 4) b[i] = b[i + 1] = b[i + 2] = (luminance(b, i) - dark) * factor
    root.putImageData(pixels, 0, y)
  }
  return tilt
}
