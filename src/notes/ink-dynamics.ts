import type { Point } from './ink'

type PenButtons = Pick<PointerEvent, 'pointerType' | 'button' | 'buttons'>
type PenDown = PenButtons & Pick<PointerEvent, 'type' | 'clientX' | 'clientY' | 'timeStamp'>

// Pointer capture continues outside a canvas. Never project an eraser sample
// back to the edge or connect two unrelated positions across that gap.
export function onInkSurface(point: Pick<PointerEvent, 'clientX' | 'clientY'>, rect: DOMRect) {
  return point.clientX >= rect.left && point.clientX <= rect.right &&
    point.clientY >= rect.top && point.clientY <= rect.bottom
}

// WebViews differ in whether they report the changed button, its mask, or
// neither. Only a pen down on an active canvas can ask for missing metadata.
export function eraserButton(e: PenButtons | PenDown, barrel: boolean) {
  if (e.pointerType !== 'pen') return false
  if (e.button === 5 || (e.buttons & 32)) return true
  if (e.button === 2 || (e.buttons & 2)) return barrel
  if (!('type' in e) || e.type !== 'pointerdown' || !window.LaticeReading?.stylusButton) return false
  const button = window.LaticeReading.stylusButton(
    e.clientX / innerWidth,
    e.clientY / innerHeight,
    performance.timeOrigin + e.timeStamp,
  )
  return button === 2 || (button === 1 && barrel)
}

export function readerPenSettings() {
  try {
    const prefs = JSON.parse(localStorage.getItem('latice-brushes') || '{}')
    return {
      pressure: prefs.pressure !== false,
      hover: prefs.hover !== false,
      buttonErase: prefs.buttonErase !== false,
      sensitivity: Number.isFinite(prefs.sensitivity) ? prefs.sensitivity : 50,
      calibration: prefs.calibration as PressureRange | undefined,
    }
  } catch {
    return { pressure: true, hover: true, buttonErase: true, sensitivity: 50, calibration: undefined }
  }
}

// Coordinates are stored in page units. Convert speed to screen pixels/ms,
// so changing zoom or pen sampling rate doesn't change the brush response.
export function forceAt(force: number, sensitivity: number) {
  const curve = 2 ** ((50 - sensitivity) / 72)
  return Math.round(100 * (0.24 + 1.58 * Math.min(1, Math.max(0, force)) ** curve)) / 100
}

// Tilt is supplied in degrees by Pointer Events. A pencil laid on its side
// exposes more graphite, while a ball tip keeps a uniform footprint.
export function stylusForce(
  force: number,
  sensitivity: number,
  nib: 'pen' | 'pencil' | 'ball',
  tiltX = 0,
  tiltY = 0,
) {
  if (nib === 'ball') return 1
  const tilt = Math.min(1, Math.hypot(tiltX, tiltY) / 75)
  const base = forceAt(force, sensitivity)
  return Math.min(2, Math.round(100 * base * (1 + tilt * tilt * (nib === 'pencil' ? 0.8 : 0.15))) / 100)
}

export function inkSample(
  point: Point,
  last: Point,
  elapsed: number,
  scale: number,
  smoothing: number,
  brush: 'pen' | 'pencil' | 'ball',
  pressure: boolean,
  lift: boolean,
) {
  const dx = point[0] - last[0],
    dy = point[1] - last[1]
  const distance = Math.hypot(dx, dy) * scale
  const speed = distance / Math.max(3, elapsed)
  if (!lift && smoothing > 0) {
    // Steady slow lines without introducing a long tail on rapid movements.
    const weight = 1 - (0.83 * (smoothing / 100)) / (1 + distance * 0.22 + speed * 0.55)
    point[0] = Math.round((last[0] + dx * weight) * 10) / 10
    point[1] = Math.round((last[1] + dy * weight) * 10) / 10
  }
  if (brush === 'ball' || !pressure) point[2] = 1
  else {
    const force = lift ? last[2] : point[2]
    const taper = brush === 'pen' ? (lift ? 0.74 : 1 - Math.min(0.22, speed * 0.12)) : 1
    const amount = Math.min(0.87, 0.48 + Math.max(0, elapsed) * 0.024)
    point[2] = Math.max(0.1, Math.round(100 * (last[2] + (force * taper - last[2]) * amount)) / 100)
  }
}

export function isPalm(w: number, h: number) {
  return Math.max(w, h) > 42 || (Math.min(w, h) > 23 && Math.max(w, h) > 31)
}

// Styluses with different nibs seldom return the whole [0,1] interval.
// Use robust endpoints from the user's own stroke. An emulated constant
// 0.5 pressure (common on unsupported screens) must not become a calibration.
export type PressureRange = { soft: number; firm: number }
export function pressureRange(samples: number[]): PressureRange | undefined {
  const measured = samples.filter((p) => Number.isFinite(p) && p > 0 && p <= 1).sort((a, b) => a - b)
  if (measured.length < 20) return
  const soft = measured[Math.floor(measured.length * 0.06)]
  const firm = measured[Math.floor(measured.length * 0.94)]
  if (firm - soft < 0.14) return
  return { soft, firm }
}

export function calibrated(force: number, range?: PressureRange) {
  if (!range || !(range.firm - range.soft >= 0.14)) return force
  const raw = (force - range.soft) / (range.firm - range.soft)
  // Keep a little headroom outside the training range.
  return Math.min(1, Math.max(0, 0.08 + 0.84 * raw))
}

// Smooth only sub-pixel wobble, in screen units. At a cusp the tangents
// diverge and the original vertex is retained, e.g. a downstroke and hook.
export function finishNib(points: Point[], scale: number, smooth: number, taper: boolean) {
  if (points.length < 3 || !(scale > 0) || (!smooth && !taper)) return points
  let arc = 0,
    prev = points[0]
  const out: Point[] = []
  for (let i = 0; i < points.length; i++) {
    const [x, y, p] = points[i]
    let tx = x,
      ty = y
    const dx = x - prev[0],
      dy = y - prev[1],
      a = Math.hypot(dx, dy)
    arc += a * scale
    const next = points[i + 1]
    if (next && smooth > 0 && a > 0) {
      const ux = next[0] - x,
        uy = next[1] - y,
        b = Math.hypot(ux, uy)
      const cos = b ? (ux * dx + uy * dy) / (a * b) : 0
      if (cos > 0.16) {
        const k = Math.min(0.44, smooth * 0.0055) * Math.min(1, (cos - 0.16) * 2.5)
        const f =
          k * Math.min(1, 1.1 / ((Math.hypot(a * ux - b * dx, a * uy - b * dy) * scale) / (a + b) || 1))
        tx += (f * (a * ux - b * dx)) / (a + b)
        ty += (f * (a * uy - b * dy)) / (a + b)
      }
    }
    out.push([Math.round(tx * 100) / 100, Math.round(ty * 100) / 100, p])
    prev = points[i]
  }
  // Some pens lift at the same XY as their last coalesced sample. Taper
  // over the last few screen pixels, never over a dot or ruled line.
  if (taper && arc > 9) {
    const lead = Math.min(3, arc * 0.12),
      tail = Math.min(5.5, arc * 0.21)
    const point = (i: number, distance: number, factor: number) => {
      const p = out[i]
      p[2] = Math.max(0.1, Math.round(100 * p[2] * (1 - factor * (1 - distance) ** 2)) / 100)
    }
    let mm = 0
    for (let i = 0; i < out.length - 1 && mm < lead; i++) {
      point(i, mm / lead, 0.24)
      mm += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]) * scale
    }
    // inkSample already narrows the final point when pointerup carries a
    // distinct position and zero pressure. A second full taper would invert
    // a rising pressure profile on sparse strokes. Preserve that natural lift.
    const last = points.length - 1
    if (points[last][2] < points[last - 1][2] * 0.94) return out
    mm = 0
    for (let i = last; i > 0 && mm < tail; i--) {
      const gap = Math.hypot(points[i - 1][0] - points[i][0], points[i - 1][1] - points[i][1]) * scale
      // With few samples a large pressure change fans out over the whole
      // segment. Confine the taper to the last few screen pixels.
      point(i, mm / tail, 0.5 * Math.min(1, tail / (gap || 1)))
      mm += gap
    }
  }
  return out
}

export type PenLocation = { x: number; y: number; at: number }
export function handNearNib(
  touch: { width: number; height: number; clientX: number; clientY: number; timeStamp: number },
  pen: PenLocation | undefined,
) {
  if (isPalm(touch.width, touch.height)) return true
  if (!pen || touch.timeStamp - pen.at > 1200) return false
  const near = Math.hypot(touch.clientX - pen.x, touch.clientY - pen.y) < 160
  return (
    (near && touch.timeStamp - pen.at < 580 && Math.max(touch.width, touch.height) >= 17) ||
    (Math.max(touch.width, touch.height) > 25 && Math.min(touch.width, touch.height) > 16)
  )
}
