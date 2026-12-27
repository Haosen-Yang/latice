import { useLayoutEffect, useRef, type ReactNode } from 'react'

interface StripProps {
  page: number
  count: number
  ratio: number
  onRead: (page: number, ratio: number) => void
  children: (page: number) => ReactNode
}

// Keep only the current leaf and its immediate surroundings alive. Keying by
// page keeps the next canvas in place as it becomes the selected page.
export function Continuous({ page, count, ratio, onRead, children }: StripProps) {
  const strip = useRef<HTMLDivElement>(null)
  const latest = useRef({ page, ratio, onRead })
  const reposition = useRef<(() => void) | undefined>(undefined)
  const start = Math.max(0, page - 1)
  const end = Math.min(count, page + 4)
  useLayoutEffect(() => {
    const seek = latest.current.page === page && latest.current.ratio !== ratio
    latest.current = { page, ratio, onRead }
    if (seek) reposition.current?.()
  })
  useLayoutEffect(() => {
    const list = strip.current!
    const view = list.closest<HTMLElement>('.read-area')!
    const slots = Array.from(list.children) as HTMLElement[]
    const active = slots[page - start]
    // ResizeObserver also handles a late crop or a mixed paper-size document.
    // Preserve the page-relative location while neighbouring placeholders shrink.
    let programmed = -1
    const align = () => {
      if (!active.isConnected || latest.current.page !== page) return
      const top = active.offsetTop + latest.current.ratio * active.offsetHeight
      if (Math.abs(view.scrollTop - top) > 0.75) {
        view.scrollTop = top
        programmed = view.scrollTop
      }
    }
    const scroll = () => {
      const top = view.scrollTop
      if (Math.abs(top - programmed) < 0.75) return
      programmed = -1
      // offsetTop is relative to the strip, leaving the reader's own top inset.
      let index = 0
      while (index + 1 < slots.length && slots[index + 1].offsetTop <= top + 0.5) index++
      const slot = slots[index]
      const fraction = Math.max(0, Math.min(1, (top - slot.offsetTop) / slot.offsetHeight))
      const next = index + start
      latest.current.page = next
      latest.current.ratio = fraction
      latest.current.onRead(next, fraction)
    }
    reposition.current = align
    align()
    const resize = new ResizeObserver(align)
    for (const slot of slots) resize.observe(slot)
    resize.observe(view)
    view.addEventListener('scroll', scroll, { passive: true })
    return () => {
      reposition.current = undefined
      resize.disconnect()
      view.removeEventListener('scroll', scroll)
    }
  }, [page, count, start, end])
  return (
    <div className="pdf-strip" ref={strip}>
      {Array.from({ length: end - start }, (_, i) => (
        <div key={start + i} className="pdf-leaf" data-pdf-slot={start + i}>
          {children(start + i)}
        </div>
      ))}
    </div>
  )
}
