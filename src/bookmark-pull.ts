import { uiText } from './i18n'
import { useRef, type Touch } from 'react'

// Keep a direct connection to the finger until the tick. After that, resistance
// increases smoothly and the page can never be pulled off the screen.
function displacement(dy: number, threshold: number) {
  const beyond = Math.max(0, dy - threshold)
  return Math.max(0, Math.min(dy, threshold) * 0.84 + 58 * (1 - Math.exp(-beyond / 69)))
}
type Pull = {
  active: boolean
  flag?: number
  armed: (x: number, y: number) => boolean
  end: (animate: boolean, commit?: boolean) => void
}

export function useBookmarkPull() {
  const hint = useRef<HTMLDivElement>(null)
  const pull = useRef<Pull | null>(null)
  const settling = useRef<Animation[]>([])
  function reset() {
    pull.current?.end(false)
    pull.current = null
    for (const animation of settling.current) animation.cancel()
    settling.current = []
    if (hint.current) hint.current.hidden = true
  }

  function begin(view: HTMLElement, t: Touch, horizontal: boolean, flag?: number, handle?: HTMLElement) {
    const { clientX: x, clientY: y } = t
    // Reserve just the upper right corner in scroll mode. A normal down swipe
    // in the rest of the viewport must still scroll or go to the previous chapter.
    if (!handle && (!horizontal || view.scrollTop > 1)) {
      const box = view.getBoundingClientRect()
      if (x < box.right - Math.min(box.width * 0.32, 136) || y > box.top + Math.min(box.height * 0.32, 220))
        return
    }
    const target = handle ?? view
    const ribbon = flag && (handle ?? view.parentElement!.querySelector<HTMLElement>('.page-flag'))
    const threshold = handle ? 44 : flag ? 56 : 70
    // Once armed, ignore small reversals when lifting the finger.
    const armed = (px: number, py: number) =>
      py - y >= threshold - (ready ? 14 : 0) && py - y > Math.abs(px - x) * (ready ? 1 : 1.4)
    const state: Pull = { active: false, flag, armed, end }
    let frame = 0,
      distance = 0,
      ticked = false,
      ready = false
    const layers = [view]
    const node = hint.current!
    function draw() {
      frame = 0
      const shift = 'translate3d(0,' + distance + 'px,0)'
      for (const layer of layers) layer.style.transform = shift
      if (ribbon) {
        const progress = Math.min(1, distance / (threshold * 0.84))
        ribbon.style.transform = 'translateY(-' + progress * 64 + '%)'
        ribbon.style.opacity = String(1 - progress * 0.48)
      }
      node.style.opacity = String(Math.min(1, Math.max(0, (distance - 5) / 31)))
      node.style.transform = 'translate3d(-50%,calc(-50% + ' + distance * 0.5 + 'px),0)'
    }
    function move(event: TouchEvent) {
      if (event.touches.length !== 1 || !window.getSelection()?.isCollapsed) return reset()
      const dx = event.touches[0].clientX - x,
        dy = event.touches[0].clientY - y
      if (!state.active) {
        if (dy < -6 || Math.abs(dx) > Math.max(8, dy * 0.75)) return reset()
        if (dy < 7) return
        state.active = true
        const marks = view.parentElement!.querySelector<HTMLElement>('.page-marks')
        if (marks) layers.push(marks)
        for (const animation of view.getAnimations()) if (animation.id === 'latice-turn') animation.cancel()
        node.style.setProperty('--pull-top', view.offsetTop + 'px')
        node.dataset.remove = String(!!flag)
        node.style.opacity = '0'
      }
      if (event.cancelable) event.preventDefault()
      const next = armed(event.touches[0].clientX, event.touches[0].clientY)
      if (next && !ticked) {
        ticked = true
        window.LaticeReading?.tick?.()
      }
      if (node.hidden || next !== ready) {
        node.hidden = false
        node.dataset.ready = String(next)
        node.lastElementChild!.textContent = uiText((next ? '松手' : '下拉') + (flag ? '取消书签' : '添加书签'))
      }
      ready = next
      distance = displacement(dy, threshold)
      if (!frame) frame = requestAnimationFrame(draw)
    }
    function end(animate: boolean, commit = false) {
      target.removeEventListener('touchmove', move)
      cancelAnimationFrame(frame)
      if (!state.active) return
      const glide =
        animate && distance > 1 && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches
      if (glide) {
        draw()
        const duration = 155 + Math.round(distance * 0.96)
        const options = { duration, easing: 'cubic-bezier(.2,.78,.25,1)' }
        const animations = layers.map((layer) =>
          layer.animate([{ transform: layer.style.transform }, { transform: 'none' }], options),
        )
        const fade = node.animate(
          [
            { opacity: node.style.opacity, transform: node.style.transform },
            { opacity: 0, transform: 'translate3d(-50%,-50%,0)' },
          ],
          { duration: Math.round(duration * 0.65), easing: 'ease-out' },
        )
        if (ribbon) {
          animations.push(
            ribbon.animate(
              [
                { transform: ribbon.style.transform, opacity: ribbon.style.opacity },
                { transform: commit ? 'translateY(-100%)' : 'none', opacity: commit ? '0' : '1' },
              ],
              { ...options, duration: commit ? 125 : duration },
            ),
          )
        }
        animations.push(fade)
        settling.current = animations
        fade.onfinish = () => {
          if (settling.current === animations) node.hidden = true
        }
        animations[0].onfinish = () => {
          if (settling.current === animations) {
            node.hidden = true
            settling.current = []
          }
        }
        node.style.opacity = '0'
      } else node.hidden = true
      // The compositor handles the return. Clear the underlying style now so
      // interruption, a new turn or rotation can never strand the page.
      for (const layer of layers) layer.style.removeProperty('transform')
      if (ribbon) {
        ribbon.style.removeProperty('transform')
        ribbon.style.removeProperty('opacity')
      }
    }
    pull.current = state
    target.addEventListener('touchmove', move, { passive: false })
  }
  function finish(t: Touch, currentFlag?: number) {
    const state = pull.current
    if (!state) return
    pull.current = null
    const commit = state.active && state.armed(t.clientX, t.clientY) && state.flag === currentFlag
    state.end(true, commit)
    if (!state.active) return
    return commit ? 'toggle' : 'cancel'
  }
  return { hint, begin, reset, finish, active: () => pull.current?.active }
}
