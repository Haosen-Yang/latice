// Both the WebView animation and the fallback scroll loop use this curve.
// x(t) = t for Bézier control points at 1/3 and 2/3. That gives us the
// visible offset and tangent on interruption without forcing style or layout.
export function turnProgress(t: number, slope: number) {
  return 1 - (1 - t) ** 2 * (1 + (2 - slope) * t)
}

export function turnVelocity(t: number, slope: number) {
  return (1 - t) * (slope + 3 * (2 - slope) * t)
}

function elapsed(animation: Animation, duration: number) {
  return Math.min(1, Math.max(0, Number(animation.currentTime) / duration))
}

export function seamStyle(phase: number, pitch: number, sign: number, bend: number, cover: boolean) {
  const x = (0.5 - phase) * pitch * sign
  const light = Math.min(1, phase * 5, (1 - phase) * 5)
  const lift = cover ? 4 * phase * (1 - phase) : 0
  const fold = cover ? ' skewX(' + bend * lift + 'deg)' : ''
  const width = 1 + lift * (0.45 + Math.abs(bend) * 0.32)
  return {
    transform: 'translate3d(' + x + 'px,0,0)' + fold + ' scaleX(' + sign * width + ')',
    opacity: String(light * (2 - light)),
  }
}

// Only the last seam is visible on a burst of taps. Keep it aligned with
// the actual column gap even when a second tap lands halfway through a turn.
function seamFrames(units: number, pitch: number, sign: number, bend: number, cover: boolean) {
  const frames: Keyframe[] = []
  const start = Math.max(0, 1 - 1 / Math.abs(units))
  if (start > 0) frames.push({ offset: 0, opacity: 0 })
  for (let i = 0; i <= 8; i++) {
    const offset = start + (1 - start) * (i / 8)
    const left = Math.min(1, Math.abs(units) * (1 - offset))
    const phase = units > 0 ? 1 - left : left
    frames.push({ offset, ...seamStyle(phase, pitch, sign, bend, cover) })
  }
  return frames
}

// Move the original, clipped article on the WebView compositor. No canvas,
// duplicated text, full-screen bitmap or message across the bridge per frame.
export function composeTurn(
  node: HTMLElement,
  edge: HTMLElement,
  from: number,
  to: number,
  duration: number,
  slope: number,
  pitch: number,
  sign: number,
  bend: number,
  finish: () => void,
) {
  const article = node.firstElementChild as HTMLElement | null
  if (
    node.dataset.pages !== 'true' ||
    article?.tagName !== 'ARTICLE' ||
    !article.animate ||
    !edge.animate ||
    !('clipPath' in article.style) ||
    article.style.clipPath ||
    Math.abs(to - from) > pitch * 3 ||
    article.hasAttribute('data-column-runs')
  )
    return
  const options: KeyframeAnimationOptions = {
    id: 'latice-slide',
    duration,
    easing: 'cubic-bezier(.33333333,' + slope / 3 + ',.66666667,1)',
    fill: 'both',
  }
  node.scrollLeft = to
  // overflow:hidden crops the viewport but the composited backing layer
  // can still span an entire chapter. Limit paint to the swept columns.
  // The article's border box is one column wide, including for RTL books.
  const left = Math.min(from, to) - 2
  const right = -Math.max(from, to) - 2
  article.style.clipPath = 'inset(-3px ' + right + 'px -3px ' + left + 'px)'
  const page = article.animate(
    [{ transform: 'translate3d(' + (to - from) + 'px,0,0)' }, { transform: 'translate3d(0,0,0)' }],
    options,
  )
  const paper = edge.animate(
    seamFrames(((to - from) * sign) / pitch, pitch, sign, bend, edge.dataset.paper === 'cover'),
    options,
  )
  page.onfinish = page.oncancel = finish
  return {
    committed: true,
    cancel() {
      page.onfinish = page.oncancel = null
      page.cancel()
      paper.cancel()
      article.style.clipPath = ''
    },
    visible() {
      const t = elapsed(page, duration)
      return {
        position: from + (to - from) * turnProgress(t, slope),
        speed: ((to - from) / duration) * turnVelocity(t, slope),
        pitch,
        sign,
      }
    },
  }
}

// Keep some ink visible at the swap. If a frame takes longer than usual,
// the reader sees the old page until the new one can actually be displayed.
export function composeFade(
  node: HTMLElement,
  to: number,
  opacity: number,
  duration: number,
  swap: boolean,
  finish: () => void,
) {
  if (node.dataset.pages !== 'true' || !node.animate || node.ownerDocument.documentElement.dataset.limited)
    return
  const dim = 0.18
  let committed = !swap
  let cancelled = false
  let from = opacity,
    end = swap ? dim : 1,
    ms = duration * (swap ? 0.4 : 1)
  function play() {
    const animation = node.animate([{ opacity: from }, { opacity: end }], {
      id: 'latice-fade',
      duration: ms,
      fill: 'both',
    })
    animation.oncancel = finish
    return animation
  }
  let active = play()
  function detach() {
    active.onfinish = active.oncancel = null
    active.cancel()
  }
  active.onfinish = swap
    ? () => {
        if (cancelled || committed) return
        detach()
        node.scrollLeft = to
        committed = true
        from = dim
        end = 1
        ms = duration * 0.6
        active = play()
        active.onfinish = finish
      }
    : finish
  return {
    get committed() {
      return committed
    },
    cancel() {
      cancelled = true
      detach()
    },
    visible: () => ({ opacity: from + (end - from) * elapsed(active, ms) }),
  }
}
