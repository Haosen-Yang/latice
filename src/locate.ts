import { revealPage } from './page-turn'
import { indexText, textBody } from './page-anchors'
import { useLayoutEffect, type RefObject } from 'react'
import type { Target } from './Find'
export function useLocate(
  inner: RefObject<HTMLElement | null>,
  area: RefObject<HTMLElement | null>,
  target: Target | undefined,
  chapter: number,
  pdf: boolean,
  highlight = 'moyu-target',
) {
  useLayoutEffect(() => {
    if (!target || target.chapter !== chapter || (!target.quote && !target.anchor && !target.pageAnchor))
      return
    const root = inner.current!,
      viewport = area.current!
    let timer: number
    function reveal(rect: DOMRect, offset: number) {
      if (revealPage(viewport, rect)) return
      viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - viewport.clientHeight * offset
      // A ResizeObserver may restore the last saved position before the native scroll event.
      // Publish the new position to both reader panes in this frame.
      viewport.dispatchEvent(new Event('scroll'))
    }
    const find = () => {
      const body = textBody(root, pdf)
      if (!body) return false
      if (target.anchor) {
        const element = findAnchor(body, target.anchor)
        if (!element) return false
        const rect = element.getBoundingClientRect()
        reveal(rect, 0.15)
        const flash = element.animate(
          [{ backgroundColor: '#ffba5066' }, { backgroundColor: 'transparent' }],
          { duration: 1700 },
        )
        flash.onfinish = () => flash.cancel()
        return true
      }
      const range = indexText(body)(target.quote, target.offset, target.mappedEnd)
      if (!range) return false
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
      if (target.pageAnchor) {
        // An unchanged scrolling layout is already at its exact saved position.
        const top = viewport.getBoundingClientRect().top
        if (!revealPage(viewport, rect) && (rect.bottom <= top || rect.top > top + 64)) reveal(rect, 0.025)
      } else {
        reveal(rect, 0.23)
        if ('highlights' in CSS && typeof Highlight !== 'undefined') {
          CSS.highlights.set(highlight, new Highlight(range))
          timer = window.setTimeout(() => CSS.highlights.delete(highlight), 3500)
        }
      }
      return true
    }
    let observer: MutationObserver | undefined
    const frame = requestAnimationFrame(() => {
      if (!find() && pdf) {
        observer = new MutationObserver(() => {
          if (find()) observer?.disconnect()
        })
        observer.observe(root, { subtree: true, childList: true })
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      clearTimeout(timer)
      if ('highlights' in CSS) CSS.highlights.delete(highlight)
    }
  }, [target, chapter, inner, area, pdf, highlight])
}

export function findAnchor(root: ParentNode, id: string) {
  const anchor = Array.from(root.querySelectorAll<HTMLElement>('[data-book-id]')).find(
    (e) => e.dataset.bookId === id,
  )
  if (!anchor || anchor.textContent?.trim()) return anchor
  return anchor.closest<HTMLElement>('p,li,aside') || anchor.nextElementSibling || anchor
}
