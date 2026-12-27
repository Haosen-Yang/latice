import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from 'react'

// Track the header with the finger. On release a critically damped spring keeps
// the last velocity and can be picked up again without a jump.
export function useSheetDrag(ref: RefObject<HTMLDialogElement | null>, close: () => void, popover: boolean) {
  const state = useRef({ pointer: -1, start: 0, offset: 0, time: 0, speed: 0, frame: 0 })
  useLayoutEffect(
    () => () => {
      cancelAnimationFrame(state.current.frame)
    },
    [],
  )

  function draw(y: number) {
    state.current.offset = y
    if (ref.current) ref.current.style.translate = y ? '0 ' + y + 'px' : ''
  }
  function settle(dismiss: boolean) {
    const s = state.current
    s.pointer = -1
    const goal = dismiss ? ref.current!.getBoundingClientRect().height : 0
    const end = () => {
      if (dismiss) close()
      else draw(0)
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !s.offset) return end()
    const k = dismiss ? 29 : 27
    const delta = s.offset - goal
    const impulse = s.speed + k * delta
    const start = performance.now()
    const tick = (ts: number) => {
      const elapsed = Math.max(0, ts - start) / 1000
      const displacement = (delta + impulse * elapsed) * Math.exp(-k * elapsed)
      if (Math.abs(displacement) < 0.55 || elapsed > 0.4) return end()
      draw(Math.max(0, goal + displacement))
      s.frame = requestAnimationFrame(tick)
    }
    s.frame = requestAnimationFrame(tick)
  }

  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (
        popover ||
        !e.isPrimary ||
        e.pointerType !== 'touch' ||
        (e.target as Element).closest('button,input,a,select') ||
        !matchMedia('(max-width:640px)').matches
      )
        return
      const s = state.current
      cancelAnimationFrame(s.frame)
      s.pointer = e.pointerId
      s.start = e.clientY - s.offset
      s.time = e.timeStamp
      s.speed = 0
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const s = state.current
      if (s.pointer !== e.pointerId) return
      const y = Math.max(0, e.clientY - s.start)
      const dt = e.timeStamp - s.time
      if (!s.offset && y < 6) return
      if (dt > 0) s.speed = Math.min(2700, Math.max(-2700, ((y - s.offset) * 1000) / dt))
      s.time = e.timeStamp
      draw(y)
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const s = state.current
      if (s.pointer !== e.pointerId) return
      if (e.timeStamp - s.time > 70) s.speed = 0
      const height = ref.current!.getBoundingClientRect().height
      settle(s.offset > 20 && s.offset + 0.13 * s.speed > Math.min(135, height * 0.27))
    },
    onLostPointerCapture(e: PointerEvent<HTMLElement>) {
      if (e.pointerId === state.current.pointer) {
        state.current.speed = 0
        settle(false)
      }
    },
  }
}
