import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Mark, Position } from './library'
import type { PageMotion } from './page-turn'
import { android } from './android'
import { indexText, isBookmark, markTarget, textBody, textOffset } from './page-anchors'
import type { OldOffsets } from './formats/common'

export function selectionOffset(root: HTMLElement | null, selection: Selection) {
  if (!root || !selection.rangeCount) return
  const range = selection.getRangeAt(0)
  const body = root.querySelector('.moyu-pdf-text') ?? root
  if (body.contains(range.startContainer)) {
    const raw = range.toString()
    return textOffset(body, range.startContainer, range.startOffset) + (raw.length - raw.trimStart().length)
  }
}

type Binding = { mark: Mark; range?: Range; color?: string; writing?: (Range | undefined)[] }
export type PagePin = {
  mark: Mark
  chapter: number
  top: number
  rects: DOMRect[]
  fallback?: string
  inkRects?: (DOMRect[] | undefined)[]
}
function firstLetter(range: Range) {
  const { startContainer: node, startOffset: i } = range
  if (node.nodeType !== Node.TEXT_NODE) return range
  const first = range.cloneRange()
  const size = (node.textContent?.codePointAt(i) ?? 0) > 0xffff ? 2 : 1
  first.setEnd(node, Math.min(node.textContent!.length, i + size))
  return first
}

// Bind once per chapter, not once per page. Keep anchors separate from the
// book HTML: mutating text nodes would break PDF.js and user's selections.
export function useHighlights(
  inner: RefObject<HTMLElement | null>,
  area: RefObject<HTMLElement | null>,
  current: RefObject<Position>,
  chapter: number,
  marks: Mark[] | undefined,
  pdf: boolean,
  motion: PageMotion,
  layout: object,
  oldOffsets?: OldOffsets,
) {
  const [pins, setPins] = useState<PagePin[]>([])
  const readPins = useRef<(() => PagePin[] | undefined) | undefined>(undefined)
  useLayoutEffect(() => {
    const root = inner.current!,
      view = area.current!
    const active = (marks || []).filter(
      (m) =>
        !m.pdfInk &&
        (oldOffsets ? (markTarget(m, oldOffsets)?.chapter ?? m.at.chapter) : m.at.chapter) === chapter,
    )
    if (!active.length) {
      setPins((old) => (old.length ? [] : old))
      return
    }
    const native = 'highlights' in CSS && typeof Highlight !== 'undefined'
    const style = document.createElement('style')
    if (native) document.head.appendChild(style)
    const names = new Set<string>()
    const clear = () => {
      names.forEach((k) => CSS.highlights.delete(k))
      names.clear()
    }
    let bindings: Binding[] = []
    const overlay = view.parentElement!.querySelector<HTMLElement>('.page-marks')
    let frame = 0
    let waiting = false
    const refresh = () => {
      if (!frame && !waiting && android) frame = requestAnimationFrame(measure)
    }
    // An animated column can move entirely on the compositor. Don't wake
    // React for every frame just to find out the page is still in flight.
    const unsubscribe = motion.onRest(() => {
      if (!waiting) return
      waiting = false
      refresh()
    })
    function measure() {
      frame = 0
      if (motion.moving) {
        // The native highlight travels with the text. Do not read the layout
        // or update every margin button for every animation frame.
        waiting = true
        setPins((old) => (old.length ? [] : old))
        return
      }
      const position = current.current
      if (position.chapter !== chapter) return
      const box = view.getBoundingClientRect()
      const page = root.dataset.pages === 'true' ? root.getBoundingClientRect() : box
      // Saving can finish in the middle of a pull's return. Positions are
      // relative to the moving overlay, hit testing is for the settled page.
      const reader = view.parentElement!.getBoundingClientRect()
      const parent = overlay?.getBoundingClientRect() ?? reader
      const pullY = parent.top - reader.top
      const last = Math.max(0, view.scrollHeight - view.clientHeight)
      const next: PagePin[] = []
      const visibility = new Map<Range, DOMRect[]>()
      function visible(range: Range) {
        const cached = visibility.get(range)
        if (cached) return cached
        const rects = Array.from(range.getClientRects()).filter(
          (r) =>
            r.width &&
            r.height &&
            r.bottom > box.top &&
            r.top < box.bottom &&
            r.left < page.right &&
            r.right > page.left,
        )
        if (pullY) for (const rect of rects) rect.y -= pullY
        visibility.set(range, rects)
        return rects
      }
      for (const { mark, range, color, writing } of bindings) {
        const rects = range ? visible(range) : []
        const inkRects = writing?.map((r) => (r ? visible(r) : undefined))
        const linked = inkRects?.find((r) => r?.length)
        let top = (linked?.[0] ?? rects[0])?.top
        if (top !== undefined) top += pullY
        if (top === undefined) {
          if (range || writing?.some(Boolean)) continue
          const delta = mark.at.ratio * last - view.scrollTop
          if (
            !pdf &&
            (root.dataset.pages === 'true'
              ? Math.abs(mark.at.ratio - position.ratio) > 0.0001 && root.scrollWidth > root.clientWidth + 1
              : delta < -2 || delta >= box.height)
          )
            continue
          top = box.top + (pdf ? 0 : delta) + 32
        }
        next.push({
          mark,
          chapter,
          top: top - parent.top,
          rects,
          inkRects,
          fallback: !native ? color : undefined,
        })
      }
      // Separate adjacent notes, even when two start on the same line.
      const notes = next.filter((pin) => pin.mark.id && !isBookmark(pin.mark)).sort((a, b) => a.top - b.top)
      const top = Math.max(box.top - parent.top + 6, next.some((pin) => isBookmark(pin.mark)) ? 70 : 0)
      const bottom = Math.max(top, box.bottom - parent.top - 30)
      const step = Math.min(34, (bottom - top) / Math.max(1, notes.length - 1))
      let cursor = top
      for (const [i, pin] of notes.entries()) {
        pin.top = Math.min(Math.max(cursor, pin.top), bottom - step * (notes.length - i - 1))
        cursor = pin.top + step
      }
      setPins((old) => (!next.length && !old.length ? old : next))
      return next
    }
    // A shortcut may toggle a bookmark before the queued scroll/rAF pair
    // updates the ribbon. Reuse the live bindings at the settled destination.
    readPins.current = () => {
      cancelAnimationFrame(frame)
      return measure()
    }
    const bind = () => {
      clear()
      const body = textBody(root, pdf)
      const find = body && active.some((m) => m.quote || m.offset !== undefined) ? indexText(body) : undefined
      let rules = ''
      bindings = active.map((mark) => {
        const target = markTarget(mark, oldOffsets)
        const range = target && find?.(target.quote, target.offset, target.mappedEnd)
        const color = mark.quote && mark.color && /^#[0-9a-f]{6}$/i.test(mark.color) ? mark.color : undefined
        if (native && color && range) {
          const name = 'moyu' + color.slice(1)
          if (!names.has(name)) {
            CSS.highlights.set(name, new Highlight())
            names.add(name)
            rules += '::highlight(' + name + '){background-color:' + color + '55;}'
          }
          CSS.highlights.get(name)!.add(range)
        }
        // Rebind only the coordinates, never insert elements into book text.
        // Closely spaced pen strokes share a Range. An older note has only a
        // first-letter anchor and cannot spill over onto a second page.
        if (mark.marginInk && find) {
          const anchors = new Map<string, Range | undefined>()
          const writing = mark.ink?.map((stroke) => {
            const a = stroke.margin
            if (!a || stroke.sheet) return
            const span = stroke.marker && a.span ? a.span : ''
            const key = a.offset + '/' + (span || a.quote) + (span ? '/line' : '')
            if (!anchors.has(key)) {
              const r = find(span || a.quote, a.offset)
              anchors.set(key, r && !span ? firstLetter(r) : r)
            }
            return anchors.get(key)
          })
          return { mark, range: range && firstLetter(range), color, writing }
        }
        return { mark, range, color }
      })
      if (native) style.textContent = rules
      refresh()
    }
    bind()
    const observer = new MutationObserver(bind)
    if (pdf) observer.observe(root, { childList: true, subtree: true })
    const size = new ResizeObserver(refresh)
    if (android) {
      size.observe(view)
      size.observe(root)
      view.addEventListener('scroll', refresh, true)
      root.addEventListener('load', refresh, true)
      document.fonts.addEventListener('loadingdone', refresh)
    }
    return () => {
      readPins.current = undefined
      unsubscribe()
      cancelAnimationFrame(frame)
      size.disconnect()
      view.removeEventListener('scroll', refresh, true)
      root.removeEventListener('load', refresh, true)
      document.fonts.removeEventListener('loadingdone', refresh)
      observer.disconnect()
      clear()
      style.remove()
    }
  }, [inner, area, current, chapter, marks, pdf, motion, layout, oldOffsets])
  return { pins, readPins }
}
