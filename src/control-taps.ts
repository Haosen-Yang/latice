// A WebView can omit its compatibility click on the first tap after a drag.
// Activate stationary button taps exactly once, preserving keyboard/mouse
// clicks, multi-touch, long presses, pen input and ordinary page scrolling.
export function controlTaps(surface: HTMLElement) {
  let tap: { button: HTMLButtonElement; x: number; y: number; time: number } | undefined
  function press(e: TouchEvent) {
    const button = (e.target as Element).closest('button')
    const t = e.touches[0]
    tap =
      button && !button.disabled && e.touches.length === 1 && !button.classList.contains('np-grip')
        ? { button, x: t.clientX, y: t.clientY, time: e.timeStamp }
        : undefined
  }
  function moved(e: TouchEvent) {
    const point = e.touches[0]
    if (tap && (e.touches.length !== 1 || Math.hypot(point.clientX - tap.x, point.clientY - tap.y) > 12))
      tap = undefined
  }
  function release(e: TouchEvent) {
    const down = tap
    tap = undefined
    const point = e.changedTouches[0]
    if (
      !down ||
      !point ||
      e.touches.length ||
      !e.cancelable ||
      e.defaultPrevented ||
      e.timeStamp - down.time > 500
    )
      return
    e.preventDefault()
    if (surface.contains(down.button) && Math.hypot(down.x - point.clientX, down.y - point.clientY) < 12)
      down.button.click()
  }
  surface.addEventListener('touchstart', press, { passive: true })
  surface.addEventListener('touchmove', moved, { passive: true })
  surface.addEventListener('touchend', release, { passive: false })
  return () => {
    surface.removeEventListener('touchstart', press)
    surface.removeEventListener('touchmove', moved)
    surface.removeEventListener('touchend', release)
  }
}
