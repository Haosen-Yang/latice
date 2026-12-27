import { useLayoutEffect, useRef } from 'react'

// Keep scroll effects out of React. The list may contain thousands of books.
export function useShelfNavigation(shown: boolean, sidebar: boolean, tab: number, search: boolean) {
  const header = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const element = header.current
    if (!element || !shown) return
    let last = -1
    const sync = () => {
      const progress = Math.min(1, Math.max(0, window.scrollY / 52))
      if (progress === last) return
      last = progress
      element.style.setProperty('--scrolled', String(progress))
      element.style.setProperty('--title-shrink', Math.round(12 * progress) + 'px')
      element.style.setProperty('--tool-shift', -Math.round(10 * progress) + 'px')
      element.style.setProperty('--heading-shift', -Math.round(33 * progress) + 'px')
    }
    sync()
    window.addEventListener('scroll', sync, { passive: true })
    return () => window.removeEventListener('scroll', sync)
  }, [shown])

  useLayoutEffect(() => {
    if (import.meta.env.MODE === 'android') return
    const bar = header.current?.querySelector<HTMLElement>('.tabs')
    const slider = bar?.querySelector<HTMLElement>('.tab-selection')
    if (!bar || !slider) return
    const align = () => {
      const active = bar.querySelector<HTMLElement>('button[aria-current],button[aria-expanded=true]')
      if (!active) return
      slider.style.width = active.offsetWidth + 'px'
      slider.style.transform = 'translate3d(' + active.offsetLeft + 'px,0,0)'
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(bar)
    bar.querySelectorAll('button').forEach((b) => observer.observe(b))
    return () => observer.disconnect()
  }, [shown, sidebar, tab, search])
  return header
}
