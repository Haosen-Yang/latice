import { useEffect, useRef } from 'react'
import './shelf-gestures.css'

export function reordered(visible: string[], all: string[], source: string, target: string) {
  const a = visible.indexOf(source),
    b = visible.indexOf(target)
  if (a < 0 || b < 0 || a === b) return all
  const next = [...visible]
  next.splice(a, 1)
  next.splice(b, 0, source)
  const items = new Set(visible)
  let i = 0
  const ordered = all.map((id) => (items.has(id) ? next[i++] : id))
  return ordered
}

type Options = { move: (from: string, to: string) => void; density: (dir: number) => void }
export function useShelfGestures(enabled: boolean, options: Options) {
  const live = useRef(options)
  live.current = options
  useEffect(() => {
    if (!enabled) return
    let row: HTMLElement | undefined, focus: HTMLElement | undefined, open: HTMLElement | undefined
    let drop: HTMLElement | undefined, ghost: HTMLElement | undefined
    let timer = 0,
      x = 0,
      y = 0,
      held = false,
      swiping = false,
      start = 0,
      distance = 0,
      block = 0
    let pinch = 0,
      grid: HTMLElement | undefined
    let scroll = 0,
      auto = 0
    const active = (el: EventTarget | null) =>
      el instanceof Element ? el.closest<HTMLElement>('.app .book-body') : null
    const tick = () => window.LaticeReading?.tick?.()
    const manage = (el: HTMLElement) =>
      el.parentElement?.querySelector<HTMLButtonElement>('.more,.volume-more,.pick-more')?.click()
    const close = () => {
      if (!open) return
      open.style.removeProperty('--reveal')
      delete open.dataset.revealed
      open = undefined
    }
    function cancel() {
      clearTimeout(timer)
      if (focus) delete focus.dataset.holding
      if (row) {
        delete row.dataset.swiping
        row.style.removeProperty('--reveal')
      }
      if (drop) delete drop.dataset.drop
      if (ghost) ghost.remove()
      if (scroll) cancelAnimationFrame(scroll)
      auto = scroll = 0
      ghost = drop = row = focus = grid = undefined
      pinch = 0
      held = swiping = false
    }
    function startTouch(e: TouchEvent) {
      const wasGrid = grid
      cancel()
      if (e.touches.length === 2 && wasGrid && (window.visualViewport?.scale ?? 1) === 1) {
        const [a, b] = Array.from(e.touches)
        grid = wasGrid
        pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        return
      }
      if (e.touches.length !== 1) return
      block = 0
      const el = active(e.target)
      const next = el?.closest<HTMLElement>('.book-list .book') ?? undefined
      if (open && next !== open && !(e.target as Element).closest('.swipe-actions')) close()
      if (!el) return
      const point = e.touches[0]
      x = point.clientX
      y = point.clientY
      focus = el
      row = next
      grid = el.closest<HTMLElement>('.book-grid[data-arrange]') ?? undefined
      start = row && open === row ? 144 : 0
      distance = start
      timer = window.setTimeout(() => {
        if (!focus?.isConnected || document.hidden) return
        close()
        held = true
        focus.dataset.holding = ''
        tick()
      }, 440)
    }
    function step() {
      scroll = 0
      if (!auto || !ghost) return
      const host = grid?.closest('.library')
      if (host && host.scrollHeight > host.clientHeight) host.scrollTop += auto
      else window.scrollBy(0, auto)
      scroll = requestAnimationFrame(step)
    }
    function move(e: TouchEvent) {
      if (pinch && e.touches.length === 2) {
        if (e.cancelable) e.preventDefault()
        const [a, b] = Array.from(e.touches)
        const now = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        if (Math.abs(now - pinch) > 40) {
          live.current.density(now > pinch ? 1 : -1)
          tick()
          block = performance.now() + 400
          cancel()
        }
        return
      }
      if (!focus || e.touches.length !== 1) return
      const point = e.touches[0]
      const dx = point.clientX - x,
        dy = point.clientY - y
      if (!held && !swiping) {
        if (Math.hypot(dx, dy) < 9) return
        clearTimeout(timer)
        if (!row || x < 24 || Math.abs(dx) < Math.abs(dy) * 1.35 || (dx > 0 && !start)) return cancel()
        swiping = true
        row.dataset.swiping = ''
      }
      if (e.cancelable) e.preventDefault()
      if (swiping && row) {
        distance = Math.min(144, Math.max(0, start - dx))
        row.style.setProperty('--reveal', -Math.round(distance) + 'px')
      } else if (held && grid) {
        if (!ghost && Math.hypot(dx, dy) < 10) return
        if (!ghost) {
          const rect = focus.getBoundingClientRect()
          ghost = focus.cloneNode(true) as HTMLElement
          ghost.classList.add('held-jacket')
          ghost.setAttribute('aria-hidden', 'true')
          ghost.tabIndex = -1
          Object.assign(ghost.style, {
            left: rect.left + 'px',
            top: rect.top + 'px',
            width: rect.width + 'px',
            height: rect.height + 'px',
          })
          document.body.append(ghost)
        }
        ghost.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0) rotate(-2deg)'
        auto = point.clientY < 92 ? -7 : point.clientY > innerHeight - 110 ? 7 : 0
        if (auto && !scroll) scroll = requestAnimationFrame(step)
        const next = document
          .elementFromPoint(point.clientX, point.clientY)
          ?.closest<HTMLElement>('.book[data-volume]')
        if (drop) delete drop.dataset.drop
        drop = next && grid.contains(next) && !next.contains(focus) ? next : undefined
        if (drop) drop.dataset.drop = ''
      }
    }
    function end(e: TouchEvent) {
      if (held || swiping || (start && row)) {
        if (e.cancelable) e.preventDefault()
        block = performance.now() + 380
        if (held && focus) {
          const from = focus.closest<HTMLElement>('[data-volume]')?.dataset.volume
          const to = drop?.dataset.volume
          if (from && to) {
            live.current.move(from, to)
            tick()
          } else if (!ghost) manage(focus)
        } else if (row) {
          close()
          if (swiping && distance > (start ? 96 : 48)) {
            open = row
            open.dataset.revealed = ''
          }
        }
      }
      cancel()
    }
    function clicked(e: MouseEvent) {
      if (active(e.target) && performance.now() < block && e.detail) {
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      close()
    }
    function menu(e: MouseEvent) {
      const book = active(e.target)
      if (!book) return
      e.preventDefault()
      if (!focus && performance.now() >= block) manage(book)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('contextmenu', menu)
    document.addEventListener('touchstart', startTouch, { capture: true, passive: true })
    document.addEventListener('touchmove', move, { capture: true, passive: false })
    document.addEventListener('touchend', end, { capture: true, passive: false })
    document.addEventListener('touchcancel', cancel, true)
    document.addEventListener('click', clicked, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
    return () => {
      cancel()
      close()
      document.removeEventListener('contextmenu', menu)
      document.removeEventListener('touchstart', startTouch, true)
      document.removeEventListener('touchmove', move, true)
      document.removeEventListener('touchend', end, true)
      document.removeEventListener('touchcancel', cancel, true)
      document.removeEventListener('click', clicked, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
    }
  }, [enabled])
}
